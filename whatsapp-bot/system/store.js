import { getDB, getUser, saveDB } from '../database/db.js';
import { isDeveloper } from '../utils/permissions.js';

const DEFAULT_ITEMS = [
  { id:'castle', name:'قصر ملكي', emoji:'🏰', price:1000000, imageCode:'1F3F0', description:'قصر فاخر يضاف إلى ممتلكاتك.' },
  { id:'villa', name:'فيلا', emoji:'🏡', price:450000, imageCode:'1F3E1', description:'فيلا خاصة ضمن ممتلكاتك.' },
  { id:'apartment', name:'شقة فاخرة', emoji:'🏢', price:180000, imageCode:'1F3E2', description:'شقة في برج سكني.' },
  { id:'plane', name:'طائرة خاصة', emoji:'✈️', price:2500000, imageCode:'2708', description:'طائرة خاصة باسمك.' },
  { id:'car', name:'سيارة رياضية', emoji:'🏎️', price:350000, imageCode:'1F3CE', description:'سيارة رياضية في مرآبك.' },
  { id:'yacht', name:'يخت', emoji:'🛥️', price:800000, imageCode:'1F6E5', description:'يخت للرحلات البحرية.' },
  { id:'computer', name:'كمبيوتر ألعاب', emoji:'💻', price:90000, imageCode:'1F4BB', description:'جهاز ألعاب متطور.' },
  { id:'tv', name:'تلفزيون ذكي', emoji:'📺', price:45000, imageCode:'1F4FA', description:'شاشة ذكية في منزلك.' },
  { id:'watch', name:'ساعة ذهبية', emoji:'⌚', price:120000, imageCode:'231A', description:'ساعة فاخرة.' },
  { id:'ring', name:'خاتم ألماس', emoji:'💍', price:200000, imageCode:'1F48D', description:'خاتم نادر ضمن مقتنياتك.' },
  { id:'diamond', name:'ماسة نادرة', emoji:'💎', price:300000, imageCode:'1F48E', description:'ماسة نادرة للعرض.' },
  { id:'helicopter', name:'مروحية خاصة', emoji:'🚁', price:1400000, imageCode:'1F681', description:'مروحية خاصة للتنقل.' },
  { id:'island', name:'جزيرة خاصة', emoji:'🏝️', price:5000000, imageCode:'1F3DD', description:'جزيرة خاصة باسمك.' },
  { id:'mansion', name:'قصر على البحر', emoji:'🏖️', price:3200000, imageCode:'1F3D6', description:'قصر فاخر على الشاطئ.' },
  { id:'farm', name:'مزرعة كبيرة', emoji:'🚜', price:280000, imageCode:'1F69C', description:'مزرعة لإنتاج المحاصيل.' },
  { id:'factory', name:'مصنع', emoji:'🏭', price:750000, imageCode:'1F3ED', description:'مصنع يضاف إلى ممتلكاتك.' },
  { id:'stadium', name:'استاد رياضي', emoji:'🏟️', price:1800000, imageCode:'1F3DF', description:'استاد رياضي خاص.' },
  { id:'gold', name:'سبائك ذهب', emoji:'🪙', price:220000, imageCode:'1FA99', description:'مجموعة سبائك ذهبية.' },
  { id:'trophy', name:'كأس أسطوري', emoji:'🏆', price:95000, imageCode:'1F3C6', description:'كأس نادر للعرض.' },
  { id:'throne', name:'عرش ملكي', emoji:'🪑', price:600000, imageCode:'1FA91', description:'عرش ملكي فاخر.' },
  { id:'submarine', name:'غواصة خاصة', emoji:'🚢', price:2100000, imageCode:'1F6A2', description:'غواصة للرحلات البحرية.' },
  { id:'satellite', name:'قمر صناعي', emoji:'🛰️', price:4000000, imageCode:'1F6F0', description:'قمر صناعي باسمك.' },
  { id:'observatory', name:'مرصد فلكي', emoji:'🔭', price:1250000, imageCode:'1F52D', description:'مرصد خاص لمراقبة النجوم والكواكب.' },
  { id:'museum', name:'متحف خاص', emoji:'🏛️', price:1650000, imageCode:'1F3DB', description:'متحف لعرض مقتنياتك النادرة.' },
  { id:'aquarium', name:'حوض مائي ضخم', emoji:'🐠', price:520000, imageCode:'1F420', description:'حوض مائي فاخر.' },
  { id:'library', name:'مكتبة ملكية', emoji:'📚', price:310000, imageCode:'1F4DA', description:'مكتبة واسعة للكتب والمخطوطات.' },
  { id:'solar-farm', name:'محطة طاقة شمسية', emoji:'☀️', price:2100000, imageCode:'2600', description:'محطة طاقة متجددة ضمن ممتلكاتك.' },
  { id:'space-station', name:'محطة فضائية', emoji:'🛸', price:8500000, imageCode:'1F6F8', description:'محطة فضائية خيالية ضمن مجموعتك.' },
  { id:'cruise-ship', name:'سفينة سياحية', emoji:'🛳️', price:3600000, imageCode:'1F6F3', description:'سفينة سياحية فاخرة.' },
  { id:'orchard', name:'بستان فواكه', emoji:'🍊', price:175000, imageCode:'1F34A', description:'بستان منتج يضاف إلى ممتلكاتك.' }
];

function catalog(db) {
  if (!Array.isArray(db.storeItems)) db.storeItems = [];
  const existing = new Set(db.storeItems.map(item => item?.id).filter(Boolean));
  for (const item of DEFAULT_ITEMS) if (!existing.has(item.id)) db.storeItems.push({ ...item });
  return db.storeItems;
}
export function getOwnedProperties(user = {}) {
  const db = getDB();
  const items = catalog(db);
  return Object.entries(user.properties || {}).filter(([, count]) => Number(count) > 0)
    .map(([id, count]) => {
      const item = items.find(entry => entry.id === id);
      return item ? { id, name: item.name, emoji: item.emoji, count: Number(count), value: item.price * Number(count) } : null;
    }).filter(Boolean);
}

function imageUrl(item) {
  if (!item.imageCode) return null;
  return 'https://cdn.jsdelivr.net/gh/hfg-gmuend/openmoji@master/color/618x618/' + item.imageCode + '.png';
}
function currency(value) { return Number(value || 0).toLocaleString('en-US') + ' ج'; }
function normalizeStoreNumber(value) {
  return String(value || '').replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
}

async function sendButtons(sock, jid, item) {
  try {
    const { sendButtons: send } = await import('baileys-buttons');
    await send(sock, jid, {
      title: 'تأكيد الشراء',
      text: 'هل تريد شراء ' + item.name + ' مقابل ' + currency(item.price) + '؟',
      footer: '🌀 SON Bot',
      buttons: [
        { id: 'store:yes:' + item.id, displayText: 'تأكيد الشراء' },
        { id: 'store:no', displayText: 'إلغاء' }
      ],
      ai: false
    });
  } catch {
    await sock.sendMessage(jid, { text: 'للتأكيد اكتب .تأكيد شراء، وللإلغاء اكتب .الغاء شراء.' });
  }
}

async function showItem(sock, jid, item, quoted) {
  const caption = item.emoji + ' ' + item.name + '\n💰 السعر: ' + currency(item.price) + '\n📝 ' + item.description;
  const url = imageUrl(item);
  if (url) {
    try { await sock.sendMessage(jid, { image: { url }, caption }, { quoted }); }
    catch { await sock.sendMessage(jid, { text: caption }, { quoted }); }
  } else await sock.sendMessage(jid, { text: caption }, { quoted });
}

export async function storeCommand(sock, message, text) {
  const jid = message.key.remoteJid;
  const sender = jid.endsWith('@g.us')
    ? (message.key.participantPn || message.key.participantAlt || message.key.participant || message.key.senderPn || jid)
    : (message.key.remoteJidAlt || message.key.senderPn || message.key.participantPn || message.key.participantAlt || message.key.participant || jid);
  const command = String(text || '').trim();
  const db = getDB();
  const user = getUser(sender);
  const numberChoice = command.match(/^\.?([٠-٩\d]{1,3})$/);
  const storeSelectionUntil = Number(user.storeSelectionUntil || 0);
  const recognized = command === '.متجر' || command === '.المتجر' ||
    command === '.ممتلكاتي' || command === '.املاكي' || command === '.أملاكي' ||
    command.startsWith('.شراء') || command.startsWith('.متجر اضافة') || command.startsWith('.متجر_اضافة') ||
    command.startsWith('store:yes:') || command === 'store:no' ||
    command === '.تأكيد شراء' || command === '.الغاء شراء' || command === '.تأكيد_شراء' || command === '.الغاء_شراء' || Boolean(numberChoice && storeSelectionUntil);
  if (!recognized) return false;
  const items = catalog(db);

  if (command === '.متجر' || command === '.المتجر') {
    const lines = ['🛒 متجر SON Bot', 'أرسل رقم السلعة لعرض التفاصيل وتأكيد الشراء، أو استخدم .شراء رقم السلعة:', ''];
    for (const [index, item] of items.entries()) {
      lines.push((index + 1) + '. ' + item.emoji + ' ' + item.name + ' — ' + currency(item.price));
    }
    lines.push('', '💵 رصيد المحفظة: ' + currency(user.wallet), '🏦 رصيد البنك: ' + (isDeveloper(sender) ? '∞' : currency(user.bank)), '', 'للشراء: .شراء رقم السلعة');
    user.storeSelectionUntil = Date.now() + 10 * 60 * 1000;
    db.users[sender] = user;
    await sock.sendMessage(jid, { text: lines.join('\n') }, { quoted: message });
    saveDB(db);
    return true;
  }

  if (command === '.ممتلكاتي' || command === '.املاكي' || command === '.أملاكي') {
    const inventory = user.properties || {};
    const owned = Object.entries(inventory).filter(([, count]) => Number(count) > 0);
    const lines = ['🏠 ممتلكاتك في SON Bot', ''];
    if (!owned.length) lines.push('لا تمتلك أي مقتنيات حتى الآن. ابدأ من .متجر');
    let total = 0;
    for (const [id, count] of owned) {
      const item = items.find(entry => entry.id === id);
      if (!item) continue;
      total += item.price * Number(count);
      lines.push(item.emoji + ' ' + item.name + ' × ' + count + ' — ' + currency(item.price * Number(count)));
    }
    lines.push('', '📦 عدد القطع: ' + owned.reduce((sum, [, count]) => sum + Number(count), 0), '💎 القيمة الإجمالية: ' + currency(total));
    await sock.sendMessage(jid, { text: lines.join('\n') }, { quoted: message });
    return true;
  }

  if (command.startsWith('store:yes:') || command === '.تأكيد شراء' || command === '.تأكيد_شراء') {
    const pending = user.pendingStorePurchase;
    if (pending && Date.now() - Number(pending.createdAt || 0) > 10 * 60 * 1000) {
      delete user.pendingStorePurchase;
      saveDB(db);
      await sock.sendMessage(jid, { text: '⌛ انتهت صلاحية تأكيد الشراء. ابدأ من .متجر مرة أخرى.' }, { quoted: message });
      return true;
    }
    const id = command.startsWith('store:yes:') ? command.split(':')[2] : pending?.id;
    const item = items.find(entry => entry.id === id);
    if (!pending || !item || pending.id !== item.id) {
      await sock.sendMessage(jid, { text: '⚠️ لا توجد عملية شراء معلّقة. افتح .متجر واختر السلعة من جديد.' }, { quoted: message });
      return true;
    }
    const price = Number(item.price);
    const wallet = Math.max(0, Number(user.wallet || 0));
    const bank = Math.max(0, Number(user.bank || 0));
    if (!isDeveloper(sender) && wallet + bank < price) {
      delete user.pendingStorePurchase;
      saveDB(db);
      await sock.sendMessage(jid, { text: '❌ رصيدك غير كافٍ. تحتاج ' + currency(price) + '، ورصيدك الكلي ' + currency(wallet + bank) + '.' }, { quoted: message });
      return true;
    }
    if (!isDeveloper(sender)) {
      const fromWallet = Math.min(wallet, price);
      user.wallet = wallet - fromWallet;
      user.bank = bank - (price - fromWallet);
    }
    user.properties ||= {};
    user.properties[item.id] = Number(user.properties[item.id] || 0) + 1;
    user.purchaseHistory ||= [];
    user.purchaseHistory.push({ itemId: item.id, price, at: Date.now() });
    delete user.pendingStorePurchase;
    db.users[sender] = user;
    saveDB(db);
    await sock.sendMessage(jid, { text:
      '🎉 تمت عملية الشراء بنجاح!\n' + item.emoji + ' ' + item.name +
      '\n💰 القيمة: ' + currency(price) +
      '\n👛 المحفظة: ' + (isDeveloper(sender) ? '∞' : currency(user.wallet)) +
      '\n🏦 البنك: ' + (isDeveloper(sender) ? '∞' : currency(user.bank)) +
      '\n📦 أُضيفت السلعة إلى .ممتلكاتي'
    }, { quoted: message });
    return true;
  }

  if (command === 'store:no' || command === '.الغاء شراء' || command === '.الغاء_شراء') {
    delete user.pendingStorePurchase;
    delete user.storeSelectionUntil;
    saveDB(db);
    await sock.sendMessage(jid, { text: 'تم إلغاء عملية الشراء.' }, { quoted: message });
    return true;
  }

  if (command.startsWith('.شراء')) {
    const token = command.slice('.شراء'.length).trim();
    const index = Number(token) - 1;
    const item = items.find(entry => entry.id === token) || items[index];
    if (!item) {
      await sock.sendMessage(jid, { text: '⚠️ اختر رقمًا صحيحًا من قائمة .متجر.' }, { quoted: message });
      return true;
    }
    user.pendingStorePurchase = { id: item.id, createdAt: Date.now() };
    delete user.storeSelectionUntil;
    db.users[sender] = user;
    saveDB(db);
    await showItem(sock, jid, item, message);
    await sendButtons(sock, jid, item);
    return true;
  }

  if (numberChoice && storeSelectionUntil) {
    delete user.storeSelectionUntil;
    if (Date.now() > storeSelectionUntil) {
      saveDB(db);
      await sock.sendMessage(jid, { text: '⌛ انتهت صلاحية اختيار المتجر. افتح .متجر من جديد ثم أرسل رقم السلعة.' }, { quoted: message });
      return true;
    }
    const index = Number(normalizeStoreNumber(numberChoice[1])) - 1;
    const item = items[index];
    if (!item) {
      user.storeSelectionUntil = Date.now() + 10 * 60 * 1000;
      db.users[sender] = user;
      saveDB(db);
      await sock.sendMessage(jid, { text: '⚠️ رقم غير موجود. اختر رقمًا من 1 إلى ' + items.length + '.' }, { quoted: message });
      return true;
    }
    user.pendingStorePurchase = { id: item.id, createdAt: Date.now() };
    db.users[sender] = user;
    saveDB(db);
    await showItem(sock, jid, item, message);
    await sendButtons(sock, jid, item);
    return true;
  }

  if (command.startsWith('.متجر اضافة') || command.startsWith('.متجر_اضافة')) {
    if (!isDeveloper(sender)) {
      await sock.sendMessage(jid, { text: '⛔ إضافة سلع للمتجر متاحة للمطور فقط.' }, { quoted: message });
      return true;
    }
    const addPrefix = command.startsWith('.متجر اضافة') ? '.متجر اضافة' : '.متجر_اضافة';
    const raw = command.slice(addPrefix.length).trim();
    const [priceText, name, emoji] = raw.split('|').map(value => value.trim());
    const price = Number(priceText);
    if (!Number.isSafeInteger(price) || price <= 0 || !name || !emoji) {
      await sock.sendMessage(jid, { text: 'الاستخدام: .متجر اضافة السعر | اسم السلعة | رمز تعبيري' }, { quoted: message });
      return true;
    }
    const id = 'custom-' + Date.now().toString(36);
    const imageCode = [...emoji].map(char => char.codePointAt(0).toString(16).toUpperCase()).filter(code => code !== 'FE0F').join('-');
    items.push({ id, name: name.slice(0, 50), emoji, price, imageCode, description: 'سلعة مضافة بواسطة المطور.' });
    saveDB(db);
    await sock.sendMessage(jid, { text: '✅ تمت إضافة ' + name + ' للمتجر.\nرقمها: ' + (items.length) + '\nالسعر: ' + currency(price) }, { quoted: message });
    return true;
  }

  return false;
}
