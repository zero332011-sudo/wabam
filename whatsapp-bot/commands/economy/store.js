import { getDB, getUser, saveDB } from '../../database/db.js';
import { isDeveloper } from '../../utils/permissions.js';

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
function recordTransaction(user, kind, amount, note = '') {
  user.transactions = Array.isArray(user.transactions) ? user.transactions : [];
  user.transactions.push({ kind, amount: Number(amount) || 0, note: String(note || ''), at: Date.now() });
  if (user.transactions.length > 200) user.transactions = user.transactions.slice(-200);
}
function normalizeStoreNumber(value) {
  return String(value || '').replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
}

async function sendButtons(sock, jid, item) {
  try {
    const { sendButtons: send } = await import('baileys-buttons');
    await send(sock, jid, {
      title: 'تأكيد الشراء',
      text: 'هل تريد شراء ' + item.name + ' مقابل ' + currency(item.price) + '؟',
      footer: '🌀 SON BOT',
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
  const recognized = command === '.المتجر' ||
    command === '.ممتلكاتي' || command === '.مخزني' || command === '.مشتريات' ||
    ['.منتجات','.فاتورتي','.فواتيري','.سعر','.بيع','.سوق','.سيارات','.سيارتي','.عقارات','.عقاراتي','.إلكترونيات','.ملابس','.صيانة','.تطوير المنتج','.تقييم المنتج','.عرض للبيع','.سحب العرض','.شراء من لاعب'].some(prefix => command === prefix || command.startsWith(prefix + ' ')) ||
    command.startsWith('.شراء') || command.startsWith('.متجر اضافة') ||
    command.startsWith('store:yes:') || command === 'store:no' ||
    command === '.تأكيد شراء' || command === '.الغاء شراء' || Boolean(numberChoice && storeSelectionUntil);
  if (!recognized) return false;
  const items = catalog(db);
  const findItem = value => items.find(item => item.id === value || String(item.name).toLocaleLowerCase('ar') === String(value).toLocaleLowerCase('ar'));
  const ownedEntries = () => Object.entries(user.properties || {}).filter(([,count]) => Number(count)>0);
  const itemCategory = name => /سيارة|مروحية|طائرة|يخت|سفينة|غواصة/.test(name)?'vehicles':/قصر|فيلا|شقة|جزيرة|مزرعة|عقار|بستان/.test(name)?'real-estate':/كمبيوتر|تلفزيون|ساعة|هاتف|جهاز|إلكترون/.test(name)?'electronics':/ملابس|قميص|حذاء|زي|قبعة/.test(name)?'clothing':'other';
  const listItems = (filter='all') => items.filter(item=>filter==='all'||itemCategory(item.name)===filter);
  const showInventory = (filter='all') => ownedEntries().map(([id,count])=>({item:items.find(x=>x.id===id),count})).filter(x=>x.item&&(filter==='all'||itemCategory(x.item.name)===filter));
  if(command==='.منتجات'){
    const rows=items.map((item,i)=>(i+1)+'. '+item.emoji+' '+item.name+' — '+currency(item.price));
    await sock.sendMessage(jid,{text:'🛍️ منتجات SON BOT\n'+rows.join('\n')+'\nللشراء: .شراء رقم المنتج'},{quoted:message});return true;
  }
  if(command==='.سيارات'||command==='.عقارات'||command==='.إلكترونيات'||command==='.ملابس'){
    const filter=command==='.سيارات'?'vehicles':command==='.عقارات'?'real-estate':command==='.إلكترونيات'?'electronics':'clothing';
    const rows=listItems(filter);
    await sock.sendMessage(jid,{text:'🛒 '+command.slice(1)+'\n'+(rows.length?rows.map(x=>x.emoji+' '+x.name+' — '+currency(x.price)+'\nللشراء: .شراء '+x.id).join('\n'):'لا توجد منتجات مسجلة في هذه الفئة بعد.')},{quoted:message});return true;
  }
  if(command==='.سيارتي'||command==='.عقاراتي'){
    const filter=command==='.سيارتي'?'vehicles':command==='.عقاراتي'?'real-estate':'all';
    const rows=showInventory(filter);
    await sock.sendMessage(jid,{text:'📦 '+command.slice(1)+'\n'+(rows.length?rows.map(x=>x.item.emoji+' '+x.item.name+' × '+x.count).join('\n'):'لا توجد ممتلكات في هذا القسم.')},{quoted:message});return true;
  }
  if(command==='.فاتورتي'||command==='.فواتيري'){
    const invoices=(user.purchaseHistory||[]).slice(command==='.فاتورتي'?-1:-20).reverse();
    await sock.sendMessage(jid,{text:'🧾 '+command.slice(1)+'\n'+(invoices.length?invoices.map(x=>{const item=items.find(v=>v.id===x.itemId);return '• '+(item?.name||x.itemId)+' — '+currency(x.price)+' — '+new Date(x.at).toLocaleString('ar-EG');}).join('\n'):'لا توجد فواتير شراء محفوظة.')},{quoted:message});return true;
  }
  if(command==='.مشتريات'){
    const history=(user.purchaseHistory||[]).slice(-30).reverse();
    await sock.sendMessage(jid,{text:'🧾 سجل مشترياتك في SON BOT\\n'+(history.length?history.map((entry,index)=>{const item=items.find(value=>value.id===entry.itemId);return (index+1)+'. '+(item?.emoji||'📦')+' '+(item?.name||entry.itemId)+' — '+currency(entry.price)+' — '+new Date(entry.at).toLocaleString('ar-EG');}).join('\\n'):'لم تسجل أي مشتريات بعد.')},{quoted:message});return true;
  }
  if(command==='.مخزني'){
    const owned=showInventory();
    const categories={vehicles:'🚗 مركبات', 'real-estate':'🏠 عقارات', electronics:'💻 إلكترونيات', clothing:'👕 ملابس', other:'📦 متنوع'};
    const totals={};
    for(const entry of owned){const key=itemCategory(entry.item.name);totals[key]=(totals[key]||0)+entry.count;}
    const lines=['📦 مخزني — ملخص المخزون',''];
    for(const [key,label] of Object.entries(categories)) if(totals[key]) lines.push(label+': '+totals[key]+' قطعة');
    lines.push('','إجمالي القطع: '+owned.reduce((sum,entry)=>sum+entry.count,0),'القيمة التقديرية: '+currency(owned.reduce((sum,entry)=>sum+entry.item.price*entry.count,0)));
    await sock.sendMessage(jid,{text:lines.join('\\n')},{quoted:message});return true;
  }
  if(command.startsWith('.سعر ')){
    const item=findItem(command.slice('.سعر '.length).trim());
    await sock.sendMessage(jid,{text:item?'💰 سعر '+item.name+': '+currency(item.price):'لم أجد هذا المنتج في المتجر.'},{quoted:message});return true;
  }
  if(command.startsWith('.بيع ')){
    const item=findItem(command.slice('.بيع '.length).trim());
    if(!item||Number(user.properties?.[item.id]||0)<1){await sock.sendMessage(jid,{text:'لا تملك هذه السلعة. راجع .ممتلكاتي.'},{quoted:message});return true;}
    user.properties[item.id]--;
    const amount=Math.floor(item.price*0.5);user.wallet=Number(user.wallet||0)+amount;
    user.saleHistory||=[];user.saleHistory.push({itemId:item.id,amount,at:Date.now()});
    recordTransaction(user,'بيع متجر',amount,item.name);
    saveDB(db);await sock.sendMessage(jid,{text:'✅ بعت '+item.name+' مقابل '+currency(amount)+'.'},{quoted:message});return true;
  }
  if(command.startsWith('.تطوير المنتج ')){
    const item=findItem(command.slice('.تطوير المنتج '.length).trim());
    if(!item||Number(user.properties?.[item.id]||0)<1){await sock.sendMessage(jid,{text:'يجب أن تمتلك المنتج أولًا.'},{quoted:message});return true;}
    user.propertyLevels||={};const level=Number(user.propertyLevels[item.id]||1),cost=Math.ceil(item.price*0.2*level);
    if(Number(user.wallet||0)<cost){await sock.sendMessage(jid,{text:'تكلفة التطوير '+currency(cost)+'. رصيدك غير كافٍ.'},{quoted:message});return true;}
    user.wallet-=cost;user.propertyLevels[item.id]=level+1;saveDB(db);
    await sock.sendMessage(jid,{text:'⬆️ تم تطوير '+item.name+' إلى المستوى '+(level+1)+'. التكلفة: '+currency(cost)},{quoted:message});return true;
  }
  if(command.startsWith('.تقييم المنتج ')){
    const parts=command.slice('.تقييم المنتج '.length).trim().split(' '),rating=Number(parts.pop()),item=findItem(parts.join(' '));
    if(!item||Number(user.properties?.[item.id]||0)<1||!Number.isInteger(rating)||rating<1||rating>5){await sock.sendMessage(jid,{text:'الاستخدام: .تقييم المنتج اسم المنتج 1-5، ويجب أن تمتلك المنتج.'},{quoted:message});return true;}
    db.storeReviews||=[];db.storeReviews.push({itemId:item.id,user:sender,rating,at:Date.now()});saveDB(db);
    await sock.sendMessage(jid,{text:'⭐ تم حفظ تقييمك '+rating+'/5 للمنتج '+item.name+'.'},{quoted:message});return true;
  }
  if(command==='.صيانة'){
    const owned=showInventory();
    if(!owned.length){await sock.sendMessage(jid,{text:'لا توجد ممتلكات تحتاج إلى صيانة.'},{quoted:message});return true;}
    const cost=owned.reduce((sum,x)=>sum+Math.max(10,Math.floor(x.item.price*0.01))*x.count,0);
    if(Number(user.wallet||0)<cost){await sock.sendMessage(jid,{text:'تكلفة صيانة الممتلكات '+currency(cost)+'. رصيدك غير كافٍ.'},{quoted:message});return true;}
    user.wallet-=cost;user.lastPropertyMaintenanceAt=Date.now();saveDB(db);
    await sock.sendMessage(jid,{text:'🔧 تمت صيانة ممتلكاتك الافتراضية. التكلفة: '+currency(cost)},{quoted:message});return true;
  }
  if(command==='.سوق'){
    db.marketplace||=[];
    const active=db.marketplace.filter(x=>x.status==='active');
    await sock.sendMessage(jid,{text:'🏪 سوق اللاعبين\n'+(active.length?active.map(x=>x.id+' — '+x.name+' — '+currency(x.price)+' — البائع '+x.seller.split('@')[0]).join('\n'):'لا توجد عروض نشطة.')+'\nللشراء: .شراء من لاعب رقم العرض'},{quoted:message});return true;
  }
  if(command.startsWith('.عرض للبيع ')){
    const parts=command.slice('.عرض للبيع '.length).trim().split(' '),price=Number(parts.pop()),item=findItem(parts.join(' '));
    if(!item||!Number.isSafeInteger(price)||price<1||price>100000000||Number(user.properties?.[item.id]||0)<1){await sock.sendMessage(jid,{text:'الاستخدام: .عرض للبيع اسم المنتج السعر، ويجب أن تمتلك المنتج.'},{quoted:message});return true;}
    db.marketplace||=[];const id='M'+Date.now().toString(36).toUpperCase();
    user.properties[item.id]--;db.marketplace.push({id,itemId:item.id,name:item.name,price,seller:sender,status:'active',createdAt:Date.now()});saveDB(db);
    await sock.sendMessage(jid,{text:'✅ تم عرض '+item.name+' للبيع برقم '+id+' مقابل '+currency(price)+'.'},{quoted:message});return true;
  }
  if(command.startsWith('.سحب العرض ')){
    const id=command.slice('.سحب العرض '.length).trim(),listing=(db.marketplace||[]).find(x=>x.id===id&&x.seller===sender&&x.status==='active');
    if(!listing){await sock.sendMessage(jid,{text:'لم أجد عرضًا نشطًا بهذا الرقم تابعًا لك.'},{quoted:message});return true;}
    listing.status='withdrawn';user.properties||={};user.properties[listing.itemId]=Number(user.properties[listing.itemId]||0)+1;saveDB(db);
    await sock.sendMessage(jid,{text:'✅ تم سحب العرض وإعادة المنتج إلى ممتلكاتك.'},{quoted:message});return true;
  }
  if(command.startsWith('.شراء من لاعب ')){
    const id=command.slice('.شراء من لاعب '.length).trim(),listing=(db.marketplace||[]).find(x=>x.id===id&&x.status==='active');
    if(!listing||listing.seller===sender){await sock.sendMessage(jid,{text:'العرض غير متاح أو لا يمكنك شراء عرضك الشخصي.'},{quoted:message});return true;}
    if(Number(user.wallet||0)<Number(listing.price)){await sock.sendMessage(jid,{text:'رصيد المحفظة غير كافٍ لشراء هذا العرض.'},{quoted:message});return true;}
    const seller=getUser(listing.seller);user.wallet-=Number(listing.price);seller.wallet=Number(seller.wallet||0)+Number(listing.price);
    recordTransaction(user,'شراء من لاعب',listing.price,listing.name);
    recordTransaction(seller,'بيع للاعب',listing.price,listing.name);
    user.properties||={};user.properties[listing.itemId]=Number(user.properties[listing.itemId]||0)+1;
    listing.status='sold';listing.buyer=sender;listing.soldAt=Date.now();saveDB(db);
    await sock.sendMessage(jid,{text:'✅ اشتريت '+listing.name+' من لاعب مقابل '+currency(listing.price)+'.'},{quoted:message});return true;
  }


  if (command === '.المتجر') {
    const lines = ['🛒 متجر SON BOT', 'أرسل رقم السلعة لعرض التفاصيل وتأكيد الشراء، أو استخدم .شراء رقم السلعة:', ''];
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

  if (command === '.ممتلكاتي') {
    const inventory = user.properties || {};
    const owned = Object.entries(inventory).filter(([, count]) => Number(count) > 0);
    const lines = ['🏠 ممتلكاتك في SON BOT', ''];
    if (!owned.length) lines.push('لا تمتلك أي مقتنيات حتى الآن. ابدأ من .المتجر');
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

  if (command.startsWith('store:yes:') || command === '.تأكيد شراء') {
    const pending = user.pendingStorePurchase;
    if (pending && Date.now() - Number(pending.createdAt || 0) > 10 * 60 * 1000) {
      delete user.pendingStorePurchase;
      saveDB(db);
      await sock.sendMessage(jid, { text: '⌛ انتهت صلاحية تأكيد الشراء. ابدأ من .المتجر مرة أخرى.' }, { quoted: message });
      return true;
    }
    const id = command.startsWith('store:yes:') ? command.split(':')[2] : pending?.id;
    const item = items.find(entry => entry.id === id);
    if (!pending || !item || pending.id !== item.id) {
      await sock.sendMessage(jid, { text: '⚠️ لا توجد عملية شراء معلّقة. افتح .المتجر واختر السلعة من جديد.' }, { quoted: message });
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
    if (!isDeveloper(sender)) recordTransaction(user, 'شراء متجر', price, item.name);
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

  if (command === 'store:no' || command === '.الغاء شراء') {
    delete user.pendingStorePurchase;
    delete user.storeSelectionUntil;
    saveDB(db);
    await sock.sendMessage(jid, { text: 'تم إلغاء عملية الشراء.' }, { quoted: message });
    return true;
  }

  if (command.startsWith('.شراء')) {
    const token = command.slice('.شراء'.length).trim();
    const index = Number(token) - 1;
    if(token==='سيارة'||token==='عقار'){const filter=token==='سيارة'?'vehicles':'real-estate';const choices=items.filter(entry=>itemCategory(entry.name)===filter);await sock.sendMessage(jid,{text:'🛒 اختر '+token+'\n'+choices.map((entry,i)=>(i+1)+'. '+entry.name+' — '+currency(entry.price)).join('\n')+'\nللشراء: .شراء اسم المنتج'},{quoted:message});return true;}
    const item = items.find(entry => entry.id === token || entry.name === token) || items[index];
    if (!item) {
      await sock.sendMessage(jid, { text: '⚠️ اختر رقمًا صحيحًا من قائمة .المتجر.' }, { quoted: message });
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
      await sock.sendMessage(jid, { text: '⌛ انتهت صلاحية اختيار المتجر. افتح .المتجر من جديد ثم أرسل رقم السلعة.' }, { quoted: message });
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

  if (command.startsWith('.متجر اضافة')) {
    if (!isDeveloper(sender)) {
      await sock.sendMessage(jid, { text: '⛔ إضافة سلع للمتجر متاحة للمطور فقط.' }, { quoted: message });
      return true;
    }
    const addPrefix = '.متجر اضافة';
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


  if (['.سعر','.بيع','.تطوير المنتج','.تقييم المنتج','.عرض للبيع','.سحب العرض','.شراء من لاعب'].includes(command)) {
    const usage = {
      '.سعر': 'استخدم: .سعر اسم المنتج',
      '.بيع': 'استخدم: .بيع اسم المنتج',
      '.تطوير المنتج': 'استخدم: .تطوير المنتج اسم المنتج',
      '.تقييم المنتج': 'استخدم: .تقييم المنتج اسم المنتج 1-5',
      '.عرض للبيع': 'استخدم: .عرض للبيع اسم المنتج السعر',
      '.سحب العرض': 'استخدم: .سحب العرض رقم العرض',
      '.شراء من لاعب': 'استخدم: .شراء من لاعب رقم العرض'
    };
    await sock.sendMessage(jid, { text: usage[command] }, { quoted: message });
    return true;
  }

  return false;
}
