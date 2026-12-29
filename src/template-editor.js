'use strict';
// Only rule data crosses this boundary. The editor never receives a roster or submitted rows.
const TemplateEditor = (() => {
  const engine = typeof module === 'undefined' ? Intake : require('./core.js');
  const parse = typeof module === 'undefined' ? parseTable : require('./parser.js').parseTable;
  const types = [
    ['text','文本'], ['id','编号'], ['integer','整数'],
    ['decimal','小数'], ['date','日期'], ['enum','单选']
  ];
  const scopes = [['all','全批次查重'], ['source','各部门内查重'], ['none','不查重']];
  const numeric = type => type === 'integer' || type === 'decimal';
  const field = (name, type = 'text', aliases = [], required = true) => ({name, type, aliases, required});

  function presets() {
    return [
      engine.template(),
      engine.template({
        name:'活动报名', scope:'all', keys:[0],
        fields:[
          field('报名编号', 'id', ['报名号','报名ID']),
          field('姓名', 'text', ['报名人','参加人']),
          {...field('参加方式', 'enum', ['参与方式']), options:['现场','线上']},
          field('备注', 'text', ['补充说明'], false)
        ]
      }),
      engine.template({
        name:'库存报送', scope:'source', keys:[0,1],
        fields:[
          field('仓位', 'text', ['库位','仓库']),
          field('物料编码', 'id', ['物料编号','货号','SKU']),
          field('物料名称', 'text', ['品名','名称']),
          {...field('结存数量', 'decimal', ['库存','库存量','数量']), min:0},
          field('盘点日期', 'date', ['日期'])
        ]
      })
    ];
  }

  function fromHeader(text, name = '自定义表') {
    if (text.length > 4096) throw Error('请只复制一行表头，最多 30 列。');
    const line = text.replace(/[\r\n]+$/, '');
    if (/[\r\n]/.test(line)) throw Error('只需一行表头。请去掉数据行，以免把真实信息保存到模板中。');
    let headers;
    try {
      headers = parse(line).headers;
    } catch (e) {
      const messages = {empty:'请先粘贴表头。', blankHeader:'表头中有空列名，请补齐。', duplicateHeader:'表头中有重名列，请修改。', tooManyColumns:'模板最多 30 列。'};
      throw Error(messages[e.code] || '请复制 Excel 的一行表头，或用英文逗号分开列名。');
    }
    return engine.template({name, scope:'none', keys:[], fields:headers.map(h => field(h))});
  }

  function encode(template) {
    return JSON.stringify({format:'shouqi-template', version:1, template:engine.template(template)}, null, 2);
  }

  function decode(text) {
    let data;
    try {
      data = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch {
      throw Error('文件不是有效的 JSON，请选择由收齐导出的规则模板。');
    }
    if (!data || data.format !== 'shouqi-template' || data.version !== 1 ||
        !data.template || Object.keys(data).length !== 3) {
      throw Error('请选择收齐的规则模板（JSON 第 1 版）。进度文件请从恢复入口打开。');
    }
    return engine.template(data.template);
  }

  // Keep inactive options and unfinished numeric inputs while changing types or moving rows.
  function draft(template) {
    const {name, scope, keys, fields} = template;
    return {name, scope, fields:fields.map((f, i) => ({
      ...f, aliases:f.aliases.join('\n'), options:(f.options || []).join('\n'),
      min:String(f.min ?? ''), max:String(f.max ?? ''), keyOrder:keys.indexOf(i), open:false
    }))};
  }

  function lines(text) {
    return text.split(/\r\n?|\n/).map(s => s.trim()).filter(Boolean);
  }

  // The engine compares decimal strings exactly. Do not silently round the
  // entered limits when converting them to JSON numbers.
  function significant(text) {
    const [base, power = '0'] = text.toLowerCase().replace(/^[+-]/, '').split('e');
    const [whole, fraction = ''] = base.split('.');
    const all = (whole + fraction).replace(/^0+/, '');
    if (!all) return '0';
    return all.replace(/0+$/, '') + 'e' + (Number(power) + all.length - fraction.length);
  }

  function compile(model) {
    const {name, scope} = model;
    const fields = model.fields.map((f, i) => {
      const item = field(f.name.trim(), f.type, lines(f.aliases), f.required);
      if (f.type === 'enum') {
        item.options = lines(f.options);
        if (!item.options.length) throw Error('第 ' + (i + 1) + ' 列为单选，请展开规则并填写选项。');
      }
      if (numeric(f.type)) {
        for (const key of ['min', 'max']) {
          const text = f[key].trim();
          if (!text) continue;
          if (text.length > 64 || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(text) || !Number.isFinite(Number(text))) {
            throw Error('第 ' + (i + 1) + ' 列的' + (key === 'min' ? '最小值' : '最大值') + '需要填数字，或留空。');
          }
          if (significant(text) !== significant(String(Number(text)))) {
            throw Error('第 ' + (i + 1) + ' 列的上下限精度过高，请减少有效数字。');
          }
          item[key] = Number(text);
        }
      }
      return item;
    });
    const keys = scope === 'none' ? [] : model.fields.map((_, i) => i)
      .filter(i => model.fields[i].keyOrder >= 0)
      .sort((a, b) => model.fields[a].keyOrder - model.fields[b].keyOrder);
    if (scope !== 'none' && !keys.length) throw Error('请勾选至少一个查重列，或将查重范围改为“不查重”。');
    return engine.template({name:name.trim(), fields, scope, keys});
  }

  function mount(container, initial, env) {
    const builtins = presets();
    const original = engine.template(initial);
    let model = draft(original);
    let active = builtins.findIndex(t => encode(t) === encode(original));
    let changed = false, request = 0;

    function node(tag, className = '', text = '', id = '') {
      const el = document.createElement(tag);
      if (className) el.className = className;
      if (id) el.id = 'tpl' + id;
      el.textContent = text;
      return el;
    }
    function button(id, text, onClick, className = '', label = '') {
      const el = node('button', className, text, id);
      el.type = 'button';
      el.onclick = onClick;
      if (label) {
        el.title = label;
        el.setAttribute('aria-label', label);
      }
      return el;
    }
    function control(id, label, value, onChange, kind = 'text') {
      const el = node(Array.isArray(kind) ? 'select' : kind === 'area' ? 'textarea' : 'input', '', '', id);
      el.setAttribute('aria-label', label);
      el.autocomplete = 'off';
      el.spellcheck = false;
      if (Array.isArray(kind)) {
        for (const [key, text] of kind) {
          const opt = node('option', '', text);
          opt.value = key;
          el.append(opt);
        }
      } else if (kind === 'area') el.rows = 2;
      else el.type = kind;
      const prop = kind === 'checkbox' ? 'checked' : 'value';
      el[prop] = value;
      const event = Array.isArray(kind) || kind === 'checkbox' ? 'onchange' : 'oninput';
      el[event] = () => onChange(el[prop]);
      return el;
    }
    function labelled(text, input, className = 'tpl-labelled') {
      const el = node('label', className);
      if (input.type === 'checkbox') el.append(input, text);
      else el.append(text, input);
      return el;
    }

    const root = node('section', 'tpl-editor');
    const title = node('div', 'tpl-line tpl-title');
    const actions = node('div', 'tpl-actions');
    const file = node('input', '', '', 'File');
    file.type = 'file';
    file.hidden = true;
    file.accept = '.json,application/json';
    actions.append(
      button('Import', '导入规则', () => file.click()),
      button('Export', '导出规则', () => download(false)),
      button('Blank', '下载空表 .xlsx', () => download(true), 'tpl-accent'),
      file
    );
    title.append(node('strong', '', '收表模板'), actions);
    const choices = node('div', 'tpl-actions tpl-presets');
    const presetButtons = builtins.map((template, i) => button('Preset-' + i, template.name, () => {
      if (active !== i) replace(template, i);
    }));
    const paste = button('Paste', '粘贴表头', () => {
      panel.hidden = !panel.hidden;
      paste.setAttribute('aria-expanded', String(!panel.hidden));
      if (!panel.hidden) header.focus();
    });
    paste.setAttribute('aria-expanded', 'false');
    paste.setAttribute('aria-controls', 'tplHeaderPanel');
    choices.append(...presetButtons, paste);
    const panel = node('div', 'tpl-panel', '', 'HeaderPanel');
    panel.hidden = true;
    const header = control('Header', '粘贴一行表头', '', clearNotice, 'area');
    header.placeholder = '例如　商品编码,商品名称,数量';
    const apply = button('Apply', '生成字段', () => {
      try {
        const name = model.name.trim() && active < 0 ? model.name : '自定义表';
        const template = fromHeader(header.value, name);
        if (replace(template, -1, true)) {
          header.value = '';
          panel.hidden = true;
          paste.setAttribute('aria-expanded', 'false');
          notice('已生成 ' + model.fields.length + ' 列，默认必填文本。可调整类型、必填和查重规则。');
          titleInput.focus();
        }
      } catch (e) { notice(e.message, true); }
    }, 'tpl-accent');
    panel.append(node('small', '', '从 Excel 复制一行列名，或用英文逗号分隔。请勿粘贴数据行。'), header, apply);
    const config = node('div', 'tpl-config');
    const titleInput = control('Name', '模板名称', model.name, value => {
      model.name = value;
      markChanged();
    });
    const scope = control('Scope', '查重范围', model.scope, value => {
      model.scope = value;
      markChanged();
      renderRows();
    }, scopes);
    config.append(labelled('模板名称', titleInput), labelled('查重范围', scope));
    const summary = node('div', 'tpl-summary', '', 'Summary');
    summary.setAttribute('aria-live', 'polite');
    const rows = node('div', 'tpl-rows');
    const bottom = node('div','tpl-line tpl-bottom');
    const count = node('small');
    const add = button('Add', '＋ 添加字段', () => {
      if (model.fields.length >= 30) return;
      model.fields.push({...field(''), aliases:'', options:'', min:'', max:'', keyOrder:-1, open:false});
      markChanged();
      renderRows(model.fields.length - 1);
    });
    bottom.append(add, count);
    const status = node('div', 'tpl-status', '', 'Status');
    status.setAttribute('role', 'status');
    root.append(title, choices, panel, status, config, summary, rows, bottom);
    container.replaceChildren(root);

    function notice(text, error = false) {
      if (!error && status.classList.contains('tpl-error')) env.error('');
      status.textContent = text;
      status.classList.toggle('tpl-error', error);
      if (error) env.error(text);
    }
    function clearNotice() {
      notice('');
    }
    function selectPreset(i) {
      active = i;
      presetButtons.forEach((button, j) => button.setAttribute('aria-pressed', String(i === j)));
    }
    function markChanged() {
      changed = true;
      ++request;
      selectPreset(-1);
      clearNotice();
    }
    function dirty() { return changed || !!header.value.trim(); }
    function replace(template, index = -1, fromPaste = false) {
      if (active < 0 && !window.confirm('替换当前模板的全部字段和规则？批次名称和部门名单会保留。')) return false;
      clearNotice();
      ++request;
      model = draft(template);
      changed = encode(template) !== encode(original);
      selectPreset(index);
      titleInput.value = model.name;
      scope.value = model.scope;
      renderRows();
      if (!fromPaste) notice('已套用「' + model.name + '」的 ' + model.fields.length + ' 个字段。');
      return true;
    }
    function get() {
      if (header.value.trim()) {
        panel.hidden = false;
        paste.setAttribute('aria-expanded', 'true');
        header.focus();
        throw Error('粘贴的表头还未生成字段。请先点“生成字段”，或清空表头输入框。');
      }
      return compile(model);
    }
    function download(blank) {
      try {
        const template = get();
        const name = template.name.replace(/[\\/:*?"<>|]/g, '_');
        if (blank) {
          env.save('空表-' + name + '.xlsx', env.workbook([template.fields.map(f => f.name)], template),
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        } else {
          env.save('规则-' + name + '.json', encode(template), 'application/json;charset=utf-8');
        }
        clearNotice();
        notice(blank ? '空表已附填写提示。编号列预设为文本，粘贴数据时请选择“仅粘贴值”。' : '规则文件只包含模板名称和字段规则。分享前请检查别名和选项。');
      } catch (e) { notice(e.message, true); }
    }
    file.onchange = async () => {
      const selected = file.files[0], token = ++request;
      file.value = '';
      if (!selected) return;
      try {
        if (selected.size > 2 * 1024 * 1024) throw Error('规则文件不能超过 2 MB。');
        const bytes = await selected.arrayBuffer();
        if (token !== request || !root.isConnected) return;
        let text;
        try { text = new TextDecoder('utf-8', {fatal:true}).decode(bytes); }
        catch { throw Error('请使用 UTF-8 编码的规则文件。'); }
        replace(decode(text));
      } catch (e) {
        if (token === request && root.isConnected) notice(e.message, true);
      }
    };

    function describeKeys() {
      const keys = model.fields.filter(f => f.keyOrder >= 0).map(f => f.name.trim() || '未命名');
      const disabled = model.scope === 'none';
      summary.classList.toggle('tpl-missing', !disabled && !keys.length);
      if (disabled) summary.textContent = '当前只检查字段内容。勾选“查重”可启用全批次查重。';
      else if (!keys.length) summary.textContent = '勾选至少一个查重列，或选择“不查重”。';
      else summary.textContent = (model.scope === 'source' ? '同一部门内，' : '整个批次中，') +
        keys.join(' ＋ ') + (keys.length > 1 ? ' 都相同才算重复。' : ' 相同就算重复。') + '查重列必须填写。';
    }

    function renderRows(focusIndex) {
      rows.replaceChildren();
      model.fields.forEach((f, index) => {
        const number = index + 1;
        const suffix = '-' + index, label = '第 ' + number + ' 列';
        const item = node('div', 'tpl-field');
        const line = node('div', 'tpl-field-line');
        const name = control('Field' + suffix, label + '名称', f.name, value => {
          f.name = value;
          markChanged();
          describeKeys();
        });
        name.placeholder = '字段名称';
        const type = control('Type' + suffix, label + '类型', f.type, value => {
          f.type = value;
          if (numeric(value) || value === 'enum') f.open = true;
          markChanged();
          showRules();
        }, types);
        const isKey = model.scope !== 'none' && f.keyOrder >= 0;
        const required = control('Required' + suffix, label + '必填', f.required, value => {
          f.required = value;
          if (!value) f.keyOrder = -1;
          markChanged();
        }, 'checkbox');
        required.disabled = isKey;
        const key = control('Key' + suffix, label + '查重', isKey, value => {
          if (value) {
            if (model.scope === 'none') {
              model.fields.forEach(column => { column.keyOrder = -1; });
              model.scope = scope.value = 'all';
            }
            f.keyOrder = Math.max(...model.fields.map(column => column.keyOrder)) + 1;
            required.checked = f.required = true;
          } else f.keyOrder = -1;
          required.disabled = value;
          markChanged();
          describeKeys();
        }, 'checkbox');
        const checks = node('div', 'tpl-checks');
        checks.append(labelled('必填', required, ''), labelled('查重', key, ''));
        const toggle = button('Rules' + suffix, '', () => {
          f.open = !f.open;
          showRules();
        }, 'tpl-rule-btn', label + '规则与别名');
        const tools = node('div', 'tpl-tools');
        function move(to) {
          model.fields.splice(index, 1);
          model.fields.splice(to, 0, f);
          markChanged();
          renderRows(to);
        }
        const up = button('Up' + suffix, '↑', () => move(index - 1), '', '上移' + label);
        const down = button('Down' + suffix, '↓', () => move(index + 1), '', '下移' + label);
        const remove = button('Delete' + suffix, '删除', () => {
          if (!window.confirm('删除' + label + '「' + (f.name.trim() || '未命名') + '」和对应规则？')) return;
          model.fields.splice(index, 1);
          markChanged();
          renderRows(Math.min(index, model.fields.length - 1));
        }, 'tpl-remove', '删除' + label);
        up.disabled = index === 0;
        remove.disabled = model.fields.length === 1;
        down.disabled = number === model.fields.length;
        tools.append(up, down, remove);
        line.append(node('span', 'tpl-index', String(number).padStart(2, '0')), name, type, checks, toggle, tools);

        const details = node('div', 'tpl-details', '', 'Details' + suffix);
        toggle.setAttribute('aria-controls', details.id);
        function input(attr, title, kind) {
          const id = attr[0].toUpperCase() + attr.slice(1) + suffix;
          return control(id, label + title, f[attr], value => {
            f[attr] = value;
            markChanged();
            describeRule();
          }, kind);
        }
        const aliases = input('aliases', '别名', 'area');
        aliases.placeholder = '如 物料编号、SKU，分行填写';
        const options = input('options', '选项', 'area');
        options.placeholder = '现场\n线上';
        const optionBlock = labelled('允许的选项 · 每行一个', options);
        const bounds = node('div', 'tpl-bounds');
        const min = input('min', '最小值'), max = input('max', '最大值');
        min.placeholder = max.placeholder = '不限';
        min.inputMode = max.inputMode = 'decimal';
        bounds.append(labelled('最小值（含）', min), labelled('最大值（含）', max));
        const hint = node('small', 'tpl-hint');
        details.append(labelled('表头别名 · 每行一个', aliases), optionBlock, bounds, hint);
        function describeRule() {
          const desc = [];
          const aliasesCount = lines(f.aliases).length;
          if (aliasesCount) desc.push(aliasesCount + ' 个别名');
          if (numeric(f.type) && (f.min || f.max)) desc.push('范围 ' + (f.min || '不限') + ' 至 ' + (f.max || '不限'));
          if (f.type === 'enum') desc.push(lines(f.options).length + ' 个选项');
          toggle.textContent = (f.open ? '收起' : '规则') + (desc.length ? ' · ' + desc.length : '');
          toggle.title = desc.join('，') || '设置别名和检查条件';
          toggle.setAttribute('aria-label', label + '规则与别名，' + toggle.title);
        }
        function showRules() {
          details.hidden = !f.open;
          optionBlock.hidden = f.type !== 'enum';
          bounds.hidden = !numeric(f.type);
          hint.hidden = numeric(f.type) || f.type === 'enum';
          hint.textContent = {
            id:'编号区分大小写和前导零。请将 Excel 编号列设为文本，避免 001 被改为 1。',
            text:'用别名匹配不同部门的列名。例如“物资名称”可匹配“品名”。',
            date:'请按 YYYY-MM-DD 填写日期，例如 2026-06-18。'
          }[f.type] || '';
          toggle.setAttribute('aria-expanded', String(f.open));
          describeRule();
        }
        showRules();
        item.append(line, details);
        rows.append(item);
        if (focusIndex === index) name.focus();
      });
      count.textContent = model.fields.length + ' / 30 列 · 展开规则可设置别名和取值';
      add.disabled = model.fields.length >= 30;
      describeKeys();
    }

    selectPreset(active);
    renderRows();
    return {get, dirty};
  }

  return {mount, presets, fromHeader, encode, decode, draft, compile};
})();
if (typeof module !== 'undefined') module.exports = TemplateEditor;
