import { randomBytes } from 'node:crypto';
import { getUser, saveDB, getDB } from '../../database/db.js';

export const SON_DAILY_DASHBOARD_COMMANDS = [
  '.عرض لوحة المتابعة اليومية', '.إنشاء لوحة المتابعة اليومية',
  '.تعديل لوحة المتابعة اليومية', '.حذف لوحة المتابعة اليومية',
  '.بحث لوحة المتابعة اليومية', '.استعراض لوحة المتابعة اليومية',
  '.تفاصيل لوحة المتابعة اليومية', '.تفعيل لوحة المتابعة اليومية',
  '.تعطيل لوحة المتابعة اليومية', '.اعتماد لوحة المتابعة اليومية'
];

const clean = value => String(value || '').trim().replace(/\s+/g, ' ').slice(0, 300);
const split = value => String(value || '').split('|').map(clean);
const makeId = () => 'dash-' + randomBytes(3).toString('hex').toUpperCase();
const commandOf = text => [...SON_DAILY_DASHBOARD_COMMANDS].sort((a, b) => b.length - a.length)
  .find(command => text === command || text.startsWith(command + ' '));
const senderOf = message => {
  const key = message.key || {};
  return key.remoteJid?.endsWith('@g.us')
    ? (key.participantPn || key.participantAlt || key.participant || key.remoteJid)
    : (key.remoteJidAlt || key.senderPn || key.participantPn || key.participantAlt || key.participant || key.remoteJid);
};
const ensureData = user => {
  user.sonProductivity ||= {};
  user.sonProductivity.dashboards = Array.isArray(user.sonProductivity.dashboards)
    ? user.sonProductivity.dashboards : [];
  return user.sonProductivity;
};
const dashboardBy = (data, key) => data.dashboards.find(item =>
  item.id.toLowerCase() === String(key || '').toLowerCase() ||
  item.name.toLocaleLowerCase() === String(key || '').toLocaleLowerCase());
const statusText = status => ({ draft: 'مسودة', approved: 'معتمد', active: 'نشط', disabled: 'معطل' }[status] || status);
const allowedWidgets = ['الأهداف', 'التركيز', 'الاستراحات', 'التقدم', 'الأولويات'];
const parseWidgets = value => [...new Set(String(value || '').split(/[،,]/).map(clean).filter(Boolean))];
const formatDashboard = (item, index) => (index + 1) + '. [' + item.id + '] ' + item.name +
  ' — ' + statusText(item.status) + ' — ' + item.widgets.join('، ');

function renderDashboard(data, dashboard) {
  const goals = data.goals || [];
  const active = goals.filter(item => item.status === 'open');
  const completed = goals.filter(item => item.status === 'completed' || Number(item.completedCount || 0) > 0);
  const lines = ['📊 『 لوحة ' + dashboard.name + ' 』'];
  for (const widget of dashboard.widgets) {
    if (widget === 'الأهداف') {
      lines.push('🎯 الأهداف المفتوحة: ' + active.length + ' | المكتملة: ' + completed.length);
    } else if (widget === 'التركيز') {
      lines.push('⏱️ وقت التركيز المسجل: ' + (data.totalFocusMinutes || 0) + ' دقيقة' +
        (data.activeFocus ? ' | جلسة جارية: ' + (data.activeFocus.label || 'تركيز عام') : ''));
    } else if (widget === 'الاستراحات') {
      const breaks = data.breaks || [];
      lines.push('☕ الاستراحات المسجلة: ' + breaks.length + ' | آخر استراحة: ' +
        (breaks.length ? breaks.at(-1).minutes + ' دقيقة' : 'لا يوجد'));
    } else if (widget === 'التقدم') {
      const total = goals.filter(item => item.status !== 'deleted').length;
      const done = goals.filter(item => item.status === 'completed' || Number(item.completedCount || 0) > 0).length;
      lines.push('📈 مؤشر الإنجاز: ' + (total ? Math.round(done / total * 100) : 0) + '%');
    } else if (widget === 'الأولويات') {
      const top = [...active].sort((a, b) =>
        ({ urgent: 0, high: 1, normal: 2, low: 3 }[a.priority] ?? 2) -
        ({ urgent: 0, high: 1, normal: 2, low: 3 }[b.priority] ?? 2)).slice(0, 3);
      lines.push('⭐ الأولويات:\n' + (top.length ? top.map(item => '• ' + item.title).join('\n') : 'لا توجد أولويات مفتوحة.'));
    }
  }
  return lines.join('\n');
}

export async function sonDailyDashboardCommand(sock, message, rawText) {
  const jid = message.key.remoteJid;
  const sender = senderOf(message);
  const text = String(rawText || '').trim();
  const command = commandOf(text);
  if (!command) return false;
  const args = clean(text.slice(command.length));
  const db = getDB();
  const user = getUser(sender);
  const data = ensureData(user);
  const send = body => sock.sendMessage(jid, { text: body }, { quoted: message });
  const persist = async body => { saveDB(db); await send(body); };
  const item = dashboardBy(data, split(args)[0]);
  const list = items => items.length ? items.map(formatDashboard).join('\n') : 'لا توجد لوحات متابعة.';

  if (command === '.عرض لوحة المتابعة اليومية') {
    const active = data.dashboards.find(value => value.id === data.activeDashboardId && value.status === 'active') ||
      data.dashboards.find(value => value.status === 'active');
    if (!active) {
      await send('📊 لا توجد لوحة نشطة. أنشئ واحدة باستخدام .إنشاء لوحة المتابعة اليومية.');
      return true;
    }
    await send(renderDashboard(data, active));
    return true;
  }

  if (command === '.استعراض لوحة المتابعة اليومية') {
    await send('📋 『 لوحات المتابعة 』\n' + list(data.dashboards.filter(value => value.status !== 'deleted')));
    return true;
  }

  if (command === '.بحث لوحة المتابعة اليومية') {
    if (!args) { await send('اكتب كلمة للبحث في أسماء اللوحات أو عناصرها.'); return true; }
    const query = args.toLocaleLowerCase();
    const results = data.dashboards.filter(value => value.status !== 'deleted' &&
      (value.name.toLocaleLowerCase().includes(query) || value.widgets.some(widget => widget.toLocaleLowerCase().includes(query))));
    await send('🔎 نتائج البحث\n' + list(results));
    return true;
  }

  if (command === '.إنشاء لوحة المتابعة اليومية') {
    const [name, rawWidgets] = split(args);
    const widgets = parseWidgets(rawWidgets);
    if (!name || !widgets.length) { await send('الصيغة: .إنشاء لوحة المتابعة اليومية الاسم | الأهداف، التركيز، التقدم'); return true; }
    const invalid = widgets.filter(widget => !allowedWidgets.includes(widget));
    if (invalid.length) { await send('عناصر اللوحة المتاحة: ' + allowedWidgets.join('، ')); return true; }
    const dashboard = { id: makeId(), name, widgets, status: 'draft', createdAt: Date.now(), updatedAt: Date.now() };
    data.dashboards.push(dashboard);
    await persist('✅ تم إنشاء لوحة المتابعة كمسودة. رقمها: ' + dashboard.id);
    return true;
  }

  if (!item || item.status === 'deleted') {
    await send('❌ لوحة المتابعة غير موجودة. استخدم .استعراض لوحة المتابعة اليومية.');
    return true;
  }

  if (command === '.تفاصيل لوحة المتابعة اليومية') {
    await send('🧾 『 تفاصيل لوحة المتابعة 』\nالرقم: ' + item.id +
      '\nالاسم: ' + item.name + '\nالحالة: ' + statusText(item.status) +
      '\nالعناصر: ' + item.widgets.join('، ') +
      '\nتاريخ الإنشاء: ' + new Date(item.createdAt).toLocaleString('ar-EG'));
    return true;
  }

  if (command === '.تعديل لوحة المتابعة اليومية') {
    const [id, name, rawWidgets] = split(args);
    const widgets = parseWidgets(rawWidgets);
    if (!name || !widgets.length || widgets.some(widget => !allowedWidgets.includes(widget))) {
      await send('الصيغة: .تعديل لوحة المتابعة اليومية الرقم | الاسم | العناصر المتاحة مفصولة بفاصلة'); return true;
    }
    item.name = name;
    item.widgets = widgets;
    item.status = 'draft';
    item.updatedAt = Date.now();
    if (data.activeDashboardId === item.id) delete data.activeDashboardId;
    await persist('✏️ تم تعديل اللوحة وإعادتها إلى المسودات.');
    return true;
  }

  if (command === '.حذف لوحة المتابعة اليومية') {
    data.dashboards = data.dashboards.filter(value => value.id !== item.id);
    if (data.activeDashboardId === item.id) delete data.activeDashboardId;
    await persist('🗑️ تم حذف لوحة المتابعة.');
    return true;
  }

  if (command === '.اعتماد لوحة المتابعة اليومية') {
    if (item.status !== 'draft') { await send('ℹ️ يمكن اعتماد المسودات فقط.'); return true; }
    item.status = 'approved';
    item.approvedAt = Date.now();
    await persist('✅ تمت الموافقة على لوحة المتابعة.');
    return true;
  }

  if (command === '.تفعيل لوحة المتابعة اليومية') {
    if (item.status !== 'approved' && item.status !== 'active' &&
        !(item.status === 'disabled' && ['approved', 'active'].includes(item.disabledFromStatus))) {
      await send('⚠️ اعتمد اللوحة أولًا باستخدام .اعتماد لوحة المتابعة اليومية.'); return true;
    }
    for (const dashboard of data.dashboards) {
      if (dashboard.id !== item.id && dashboard.status === 'active') dashboard.status = 'approved';
    }
    item.status = 'active';
    delete item.disabledFromStatus;
    item.activatedAt = Date.now();
    data.activeDashboardId = item.id;
    await persist('🟢 تم تفعيل لوحة المتابعة اليومية.');
    return true;
  }

  if (command === '.تعطيل لوحة المتابعة اليومية') {
    if (item.status !== 'active') { await send('ℹ️ اللوحة غير نشطة.'); return true; }
    item.disabledFromStatus = item.status;
    item.status = 'disabled';
    item.disabledAt = Date.now();
    if (data.activeDashboardId === item.id) delete data.activeDashboardId;
    await persist('⏸️ تم تعطيل لوحة المتابعة.');
    return true;
  }

  return false;
}
