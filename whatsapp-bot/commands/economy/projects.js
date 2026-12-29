import { getDB, getUser, saveDB } from '../../database/db.js';

const PROJECT_TYPES = [
  { id: 'shop', name: 'متجر', price: 50000, daily: 1800, emoji: '🏪' },
  { id: 'restaurant', name: 'مطعم', price: 85000, daily: 2900, emoji: '🍽️' },
  { id: 'workshop', name: 'ورشة صيانة', price: 110000, daily: 3600, emoji: '🔧' },
  { id: 'farm', name: 'مزرعة تجارية', price: 135000, daily: 4200, emoji: '🌾' },
  { id: 'factory', name: 'مصنع', price: 250000, daily: 8200, emoji: '🏭' },
  { id: 'tech', name: 'شركة تقنية', price: 320000, daily: 10500, emoji: '💻' }
];
const money = value => Math.max(0, Math.floor(Number(value) || 0)).toLocaleString('en-US') + ' ج';
const normalize = value => String(value || '').trim().toLocaleLowerCase('ar');
const getProject = (user, id) => (user.businessProjects || []).find(project => project.id === id || normalize(project.name) === normalize(id));

function debit(user, amount) {
  const wallet = Math.max(0, Number(user.wallet || 0));
  const bank = Math.max(0, Number(user.bank || 0));
  if (wallet + bank < amount) return false;
  const fromWallet = Math.min(wallet, amount);
  user.wallet = wallet - fromWallet;
  user.bank = bank - (amount - fromWallet);
  return true;
}

export async function projectsCommand(sock, message, rawText) {
  const jid = message.key.remoteJid;
  const sender = jid.endsWith('@g.us')
    ? (message.key.participantPn || message.key.participantAlt || message.key.senderPn || message.key.participant || jid)
    : (message.key.remoteJidAlt || message.key.senderPn || message.key.participantPn || message.key.participantAlt || message.key.participant || jid);
  const text = String(rawText || '').trim().replace(/\s+/g, ' ');
  const db = getDB();
  const user = getUser(sender);
  const projects = Array.isArray(user.businessProjects) ? user.businessProjects : [];
  const send = body => sock.sendMessage(jid, { text: body }, { quoted: message });

  if (text === '.المشاريع' || text === '.مشاريع') {
    const lines = ['🏢 『 مشاريع SON BOT الافتراضية 』', 'كل الأسعار والأرباح افتراضية داخل اللعبة.', ''];
    for (const item of PROJECT_TYPES) lines.push(item.emoji + ' ' + item.name + ' — شراء: ' + money(item.price) + ' — دخل يومي أساسي: ' + money(item.daily));
    lines.push('', 'للشراء: .شراء مشروع اسم المشروع', 'لمشاريعك: .مشاريعي');
    await send(lines.join('\n')); return true;
  }

  if (text === '.مشاريعي') {
    const lines = ['🏢 『 مشاريعي 』', ''];
    if (!projects.length) lines.push('لا تملك مشاريع حتى الآن. استخدم .المشاريع.');
    for (const p of projects) {
      const type = PROJECT_TYPES.find(item => item.id === p.typeId);
      lines.push((type?.emoji || '🏢') + ' ' + p.name + ' | المستوى ' + p.level + ' | دخل يومي ' + money(Math.round((type?.daily || 0) * (1 + (Number(p.level || 1) - 1) * 0.2))));
    }
    await send(lines.join('\n')); return true;
  }

  if (text.startsWith('.شراء مشروع ')) {
    const name = text.slice('.شراء مشروع '.length).trim();
    const type = PROJECT_TYPES.find(item => normalize(item.name) === normalize(name) || item.id === name);
    if (!type) { await send('لم أجد هذا المشروع. استخدم .المشاريع لعرض الأنواع.'); return true; }
    if (projects.some(p => p.typeId === type.id)) { await send('لديك مشروع من هذا النوع بالفعل. يمكنك تطويره بدل شراء نسخة أخرى.'); return true; }
    if (projects.length >= 10) { await send('وصلت إلى الحد الأقصى: 10 مشاريع لكل لاعب.'); return true; }
    if (!debit(user, type.price)) { await send('رصيدك غير كافٍ. تحتاج ' + money(type.price) + ' بين المحفظة والبنك.'); return true; }
    user.businessProjects ||= [];
    const project = { id: 'biz-' + Date.now().toString(36), typeId: type.id, name: type.name, level: 1, purchasedAt: Date.now(), incomeClaimedAt: Date.now(), totalIncome: 0 };
    user.businessProjects.push(project);
    user.businessProjectInvoices ||= [];
    user.businessProjectInvoices.push({ kind: 'purchase', projectId: project.id, amount: type.price, at: Date.now() });
    saveDB(db);
    await send('🎉 تم شراء مشروعك الافتراضي: ' + type.name + '\n💰 التكلفة: ' + money(type.price) + '\n📈 المستوى: 1\nاستخدم .مشاريعي لعرض مشاريعك.');
    return true;
  }

  if (text === '.اسم المشروع') { await send('الاستخدام: .اسم المشروع رقم المشروع | الاسم الجديد\nمثال: .اسم المشروع 1 | مطعم سوهاج\nلمعرفة أرقام مشاريعك: .مشاريعي'); return true; }
  if (text.startsWith('.اسم المشروع ')) {
    const value = text.slice('.اسم المشروع '.length).trim();
    const [id, ...nameParts] = value.split('|');
    const project = getProject(user, id.trim());
    const name = nameParts.join('|').trim();
    if (!project || !name || name.length > 35) { await send('الاستخدام: .اسم المشروع رقم المشروع | الاسم الجديد\nيمكنك معرفة مشاريعك من .مشاريعي.'); return true; }
    project.name = name;
    saveDB(db);
    await send('✅ تم تغيير اسم المشروع إلى: ' + name);
    return true;
  }

  if (text.startsWith('.تطوير مشروع ')) {
    const project = getProject(user, text.slice('.تطوير مشروع '.length));
    if (!project) { await send('لم أجد المشروع. استخدم .مشاريعي.'); return true; }
    const type = PROJECT_TYPES.find(item => item.id === project.typeId);
    const level = Number(project.level || 1);
    if (level >= 10) { await send('وصل المشروع إلى أقصى مستوى تطوير (10).'); return true; }
    const cost = Math.round(type.price * (0.35 + level * 0.2));
    if (!debit(user, cost)) { await send('رصيدك غير كافٍ للتطوير. التكلفة: ' + money(cost)); return true; }
    project.level = level + 1;
    user.businessProjectInvoices ||= [];
    user.businessProjectInvoices.push({ kind: 'upgrade', projectId: project.id, amount: cost, level: project.level, at: Date.now() });
    saveDB(db);
    await send('⬆️ تم تطوير ' + project.name + ' إلى المستوى ' + project.level + '.\n💰 التكلفة: ' + money(cost) + '\n📈 يزيد الدخل اليومي الأساسي 20% لكل مستوى إضافي.');
    return true;
  }

  if (text === '.دخل المشاريع' || text === '.استلام دخل المشاريع') {
    if (!projects.length) { await send('لا تملك مشاريع. استخدم .المشاريع.'); return true; }
    const now = Date.now();
    let total = 0;
    const lines = ['💰 『 دخل المشاريع الافتراضي 』', ''];
    for (const p of projects) {
      const type = PROJECT_TYPES.find(item => item.id === p.typeId);
      if (!type) continue;
      const elapsedDays = Math.min(30, Math.max(0, (now - Number(p.incomeClaimedAt || now)) / 86400000));
      const amount = Math.floor(type.daily * (1 + (Number(p.level || 1) - 1) * 0.2) * elapsedDays);
      total += amount;
      lines.push('• ' + p.name + ': ' + money(amount));
      if (text === '.استلام دخل المشاريع') {
        p.incomeClaimedAt = now;
        p.totalIncome = Number(p.totalIncome || 0) + amount;
      }
    }
    if (text === '.استلام دخل المشاريع' && total > 0) {
      user.wallet = Number(user.wallet || 0) + total;
      user.businessProjectInvoices ||= [];
      user.businessProjectInvoices.push({ kind: 'income', amount: total, at: now });
      saveDB(db);
      lines.push('', '✅ تمت إضافة ' + money(total) + ' إلى محفظتك.');
    } else if (text === '.استلام دخل المشاريع') {
      await send('لا يوجد دخل مستحق للاستلام الآن.'); return true;
    } else lines.push('', 'للاستلام: .استلام دخل المشاريع');
    await send(lines.join('\n')); return true;
  }

  return false;
}
