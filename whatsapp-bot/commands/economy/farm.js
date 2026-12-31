import { getDB, getUser, saveDB } from '../../database/db.js';

const CROPS = [
  { id: 'قمح', price: 120, seed: 25, growMs: 10 * 60 * 1000, emoji: '🌾' },
  { id: 'ذرة', price: 190, seed: 40, growMs: 15 * 60 * 1000, emoji: '🌽' },
  { id: 'طماطم', price: 240, seed: 55, growMs: 20 * 60 * 1000, emoji: '🍅' },
  { id: 'جزر', price: 160, seed: 35, growMs: 12 * 60 * 1000, emoji: '🥕' }
];
const ANIMALS = [
  { id: 'دجاجة', price: 700, product: 'بيض', productPrice: 90, emoji: '🐔' },
  { id: 'بقرة', price: 3500, product: 'حليب', productPrice: 320, emoji: '🐄' },
  { id: 'خروف', price: 2400, product: 'صوف', productPrice: 250, emoji: '🐑' }
];
const money = n => Math.max(0, Math.floor(Number(n) || 0)).toLocaleString('en-US') + ' ج';
const normalize = s => String(s || '').trim().toLocaleLowerCase('ar');
const send = (sock, jid, message, text) => sock.sendMessage(jid, { text }, { quoted: message });

function ensureFarm(user) {
  user.farm ||= { level: 1, land: 4, seeds: {}, crops: [], animals: [], products: {}, log: [] };
  const f = user.farm;
  f.seeds ||= {}; f.crops ||= []; f.animals ||= []; f.products ||= {}; f.log ||= []; f.feed = Math.max(0, Math.floor(Number(f.feed) || 0));
  return f;
}
function debit(user, amount) {
  if (Number(user.wallet || 0) < amount) return false;
  user.wallet = Number(user.wallet || 0) - amount;
  return true;
}
function cropType(name) { return CROPS.find(x => normalize(x.id) === normalize(name)); }
function animalType(name) { return ANIMALS.find(x => normalize(x.id) === normalize(name)); }

export async function farmCommand(sock, message, rawText) {
  const jid = message.key.remoteJid;
  const sender = jid.endsWith('@g.us')
    ? (message.key.participantPn || message.key.participantAlt || message.key.senderPn || message.key.participant || jid)
    : (message.key.remoteJidAlt || message.key.senderPn || message.key.participantPn || message.key.participantAlt || message.key.participant || jid);
  const text = String(rawText || '').trim().replace(/\s+/g, ' ');
  const recognized = ['.المزرعة','.أرضي','.مخزن المزرعة','.بذور','.سقي','.محصولي','.حالة المحاصيل','.حصاد','.بيع المحصول','.حيوانات','.إطعام','.منتجات الحيوانات','.جمع المنتجات','.بيع منتجات الحيوانات','.تطوير المزرعة','.توسعة الأرض','.دخل المزرعة','.سجل المزرعة','.أدوات المزرعة','.طقس المزرعة','.مهام المزرعة','.مكافأة المزرعة','.إحصائيات المزرعة','.شراء بذور','.زراعة','.شراء حيوان','.شراء أداة','.علاج حيوان','.بيع حيوان','.مخزون الأعلاف','.شراء أعلاف'].includes(text) || ['.شراء بذور ','.زراعة ','.شراء حيوان ','.شراء أداة ','.بيع حيوان ','.شراء أعلاف '].some(prefix => text.startsWith(prefix));
  if (!recognized) return false;
  const db = getDB();
  const user = getUser(sender);
  const farm = ensureFarm(user);
  const reply = body => send(sock, jid, message, body);

  if (text === '.المزرعة' || text === '.أرضي' || text === '.مخزن المزرعة') {
    const planted = farm.crops.length;
    const animals = farm.animals.length;
    await reply('🌴 『 مزرعة SON الافتراضية 』\n⭐ المستوى: ' + farm.level + '\n🌱 مساحة الأرض: ' + farm.land + ' خانات\n🌾 المحاصيل المزروعة: ' + planted + '\n🐾 الحيوانات: ' + animals + '\n🌰 البذور: ' + Object.entries(farm.seeds).map(([k,v]) => k + ' × ' + v).join('، ') .replace(/^$/, 'لا يوجد') + '\n📦 المنتجات: ' + Object.entries(farm.products).map(([k,v]) => k + ' × ' + v).join('، ').replace(/^$/, 'لا يوجد') + '\n💰 المحفظة: ' + money(user.wallet) + '\nاستخدم .بذور أو .حيوانات لبدء المزرعة.');
    return true;
  }

  if (text === '.بذور') {
    await reply('🌱 『 متجر البذور 』\n' + CROPS.map(c => c.emoji + ' ' + c.id + ' — ' + money(c.seed) + ' للبذرة — حصاد ' + money(c.price)).join('\n') + '\nللشراء: .شراء بذور اسم المحصول عدد');
    return true;
  }

  if (text.startsWith('.شراء بذور ')) {
    const args = text.slice('.شراء بذور '.length).trim().split(' ');
    const countText = args.pop();
    const count = Number(countText);
    const crop = cropType(args.join(' '));
    if (!crop || !Number.isInteger(count) || count < 1 || count > 100) { await reply('الاستخدام: .شراء بذور قمح 5'); return true; }
    const cost = crop.seed * count;
    if (!debit(user, cost)) { await reply('رصيد المحفظة غير كافٍ. التكلفة: ' + money(cost)); return true; }
    farm.seeds[crop.id] = Number(farm.seeds[crop.id] || 0) + count;
    farm.log.push({ action: 'buy-seeds', crop: crop.id, count, cost, at: Date.now() });
    saveDB(db);
    await reply('✅ اشتريت ' + count + ' بذور ' + crop.id + ' مقابل ' + money(cost) + '.');
    return true;
  }

  if (text.startsWith('.زراعة ')) {
    const crop = cropType(text.slice('.زراعة '.length));
    if (!crop) { await reply('محصول غير معروف. استخدم .بذور.'); return true; }
    if (farm.crops.length >= farm.land) { await reply('الأرض ممتلئة. حصاد المحاصيل أو استخدم .توسعة الأرض.'); return true; }
    if (Number(farm.seeds[crop.id] || 0) < 1) { await reply('لا تملك بذور ' + crop.id + '. استخدم .شراء بذور ' + crop.id + ' 1'); return true; }
    farm.seeds[crop.id]--;
    farm.crops.push({ cropId: crop.id, plantedAt: Date.now(), wateredAt: 0 });
    farm.log.push({ action: 'plant', crop: crop.id, at: Date.now() });
    saveDB(db);
    await reply('🌱 زرعت ' + crop.id + '. اسقِ المحصول باستخدام .سقي، ثم انتظر اكتمال نموه.');
    return true;
  }

  if (text === '.سقي') {
    if (!farm.crops.length) { await reply('لا توجد محاصيل تحتاج إلى الري.'); return true; }
    const now = Date.now();
    for (const crop of farm.crops) crop.wateredAt = now;
    farm.log.push({ action: 'water', count: farm.crops.length, at: now });
    saveDB(db);
    await reply('💧 تم ري ' + farm.crops.length + ' من المحاصيل.'); return true;
  }

  if (text === '.محصولي' || text === '.حالة المحاصيل') {
    if (!farm.crops.length) { await reply('لا توجد محاصيل مزروعة حاليًا.'); return true; }
    const lines = farm.crops.map((item, i) => {
      const type = cropType(item.cropId);
      const ready = type && item.wateredAt && Date.now() - item.plantedAt >= type.growMs && item.wateredAt >= item.plantedAt;
      return (i + 1) + '. ' + (type?.emoji || '🌱') + ' ' + item.cropId + (ready ? ' — جاهز للحصاد' : item.wateredAt ? ' — ينمو' : ' — يحتاج إلى ري');
    });
    await reply('🌾 『 محاصيلي 』\n' + lines.join('\n') + '\nللحصد: .حصاد'); return true;
  }

  if (text === '.حصاد') {
    const now = Date.now();
    const ready = farm.crops.filter(item => {
      const type = cropType(item.cropId);
      return type && item.wateredAt >= item.plantedAt && item.wateredAt > 0 && now - item.plantedAt >= type.growMs;
    });
    if (!ready.length) { await reply('لا يوجد محصول ناضج وجاهز للحصاد. تأكد من الري وانتظر اكتمال النمو.'); return true; }
    for (const item of ready) {
      const type = cropType(item.cropId);
      farm.products[type.id] = Number(farm.products[type.id] || 0) + 1;
      farm.crops.splice(farm.crops.indexOf(item), 1);
    }
    farm.log.push({ action: 'harvest', count: ready.length, at: now });
    saveDB(db);
    await reply('🎉 تم حصاد ' + ready.length + ' محصول. المنتجات محفوظة في مخزن المزرعة.'); return true;
  }

  if (text === '.بيع المحصول') {
    let total = 0, count = 0;
    for (const crop of CROPS) {
      const amount = Number(farm.products[crop.id] || 0);
      total += amount * crop.price; count += amount; farm.products[crop.id] = 0;
    }
    if (!count) { await reply('لا توجد محاصيل جاهزة للبيع.'); return true; }
    user.wallet = Number(user.wallet || 0) + total;
    farm.log.push({ action: 'sell-crops', count, total, at: Date.now() });
    saveDB(db);
    await reply('💰 تم بيع ' + count + ' من المحاصيل مقابل ' + money(total) + '.'); return true;
  }

  if (text === '.حيوانات') {
    await reply('🐾 『 حيوانات المزرعة 』\n' + ANIMALS.map(a => a.emoji + ' ' + a.id + ' — ' + money(a.price) + ' — المنتج: ' + a.product).join('\n') + '\nللشراء: .شراء حيوان دجاجة');
    return true;
  }

  if (text.startsWith('.شراء حيوان ')) {
    const animal = animalType(text.slice('.شراء حيوان '.length));
    if (!animal) { await reply('حيوان غير معروف. استخدم .حيوانات.'); return true; }
    if (farm.animals.length >= farm.level * 3) { await reply('حظيرة المزرعة ممتلئة. طوّر المزرعة لزيادة سعتها.'); return true; }
    if (!debit(user, animal.price)) { await reply('رصيد المحفظة غير كافٍ. التكلفة: ' + money(animal.price)); return true; }
    farm.animals.push({ animalId: animal.id, fedAt: 0, productAt: 0, health: 100, createdAt: Date.now() });
    farm.log.push({ action: 'buy-animal', animal: animal.id, at: Date.now() });
    saveDB(db);
    await reply('🐾 تمت إضافة ' + animal.id + ' إلى مزرعتك. استخدم .إطعام لتبدأ دورة الإنتاج.'); return true;
  }

  if (text === '.مخزون الأعلاف') {
    await reply('🌾 مخزون الأعلاف: ' + farm.feed + ' وحدة\n🐾 الحيوانات: ' + farm.animals.length + '\nلشراء الأعلاف: .شراء أعلاف عدد');
    return true;
  }

  if (text.startsWith('.شراء أعلاف')) {
    const rawCount = text.slice('.شراء أعلاف'.length).trim();
    const count = rawCount ? Number(rawCount.replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))) : 1;
    if (!Number.isInteger(count) || count < 1 || count > 100) {
      await reply('الاستخدام: .شراء أعلاف 5 — من 1 إلى 100 وحدة.');
      return true;
    }
    const cost = count * 100;
    if (!debit(user, cost)) {
      await reply('رصيد المحفظة غير كافٍ. التكلفة: ' + money(cost));
      return true;
    }
    farm.feed += count;
    farm.log.push({ action: 'buy-feed', count, cost, at: Date.now() });
    saveDB(db);
    await reply('✅ اشتريت ' + count + ' وحدة علف مقابل ' + money(cost) + '.\nالمخزون الحالي: ' + farm.feed);
    return true;
  }

  if (text === '.بيع حيوان' || text.startsWith('.بيع حيوان ')) {
    if (!farm.animals.length) { await reply('لا توجد حيوانات للبيع.'); return true; }
    const token = text.slice('.بيع حيوان'.length).trim();
    if (!token) {
      await reply('🐾 حيواناتك الحالية:\n' + farm.animals.map((animal, i) => {
        const type = animalType(animal.animalId);
        return (i + 1) + '. ' + (type?.emoji || '🐾') + ' ' + animal.animalId + ' — سعر البيع ' + money(Math.floor((type?.price || 0) * 0.5));
      }).join('\n') + '\nللبيع: .بيع حيوان رقم الحيوان');
      return true;
    }
    const index = Number(token.replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))) - 1;
    const animalIndex = Number.isInteger(index) && index >= 0 ? index : farm.animals.findIndex(animal => normalize(animal.animalId) === normalize(token));
    const animal = farm.animals[animalIndex];
    if (!animal) { await reply('لم أجد هذا الحيوان. استخدم .بيع حيوان لعرض قائمتك.'); return true; }
    const type = animalType(animal.animalId);
    const amount = Math.floor((type?.price || 0) * 0.5);
    farm.animals.splice(animalIndex, 1);
    user.wallet = Number(user.wallet || 0) + amount;
    farm.log.push({ action: 'sell-animal', animal: animal.animalId, amount, at: Date.now() });
    saveDB(db);
    await reply('✅ تم بيع ' + animal.animalId + ' مقابل ' + money(amount) + '.');
    return true;
  }

  if (text === '.علاج حيوان') {
    if (!farm.animals.length) { await reply('لا توجد حيوانات في المزرعة.'); return true; }
    const now = Date.now();
    let treated = 0, cost = 0;
    const treatmentPlan = farm.animals.map(animal => {
      const lastCare = Number(animal.healthCheckedAt || animal.fedAt || animal.createdAt || now);
      const missedDays = Math.floor(Math.max(0, now - lastCare) / (24 * 60 * 60 * 1000));
      const health = Math.max(0, Math.min(100, Number(animal.health ?? 100) - missedDays * 10));
      if (health >= 100) return { animal, health, fee: 0 };
      const fee = Math.ceil((100 - health) / 10) * 50;
      treated++;
      cost += fee;
      return { animal, health: 100, fee };
    });
    if (!treated) {
      for (const item of treatmentPlan) { item.animal.health = item.health; item.animal.healthCheckedAt = now; }
      saveDB(db);
      await reply('✅ حيواناتك بصحة جيدة ولا تحتاج إلى علاج.');
      return true;
    }
    if (!debit(user, cost)) { await reply('تحتاج ' + money(cost) + ' لعلاج الحيوانات. لم يتم تغيير صحتها.'); return true; }
    for (const item of treatmentPlan) { item.animal.health = item.health; item.animal.healthCheckedAt = now; }
    farm.log.push({ action: 'treat-animals', count: treated, cost, at: now });
    saveDB(db);
    await reply('🩺 تم علاج ' + treated + ' حيوان مقابل ' + money(cost) + '.');
    return true;
  }

  if (text === '.إطعام') {
    if (!farm.animals.length) { await reply('لا توجد حيوانات في المزرعة.'); return true; }
    const now = Date.now();
    const cost = farm.animals.length * 30;
    let paidCost = 0;
    if (farm.feed >= farm.animals.length) {
      farm.feed -= farm.animals.length;
    } else if (!debit(user, cost)) {
      await reply('تحتاج ' + money(cost) + ' لإطعام الحيوانات، أو اشترِ علفًا باستخدام .شراء أعلاف.');
      return true;
    } else {
      paidCost = cost;
    }
    for (const animal of farm.animals) {
      animal.fedAt = now;
      animal.health = Math.min(100, Number(animal.health ?? 100) + 10);
    }
    farm.log.push({ action: 'feed', count: farm.animals.length, cost: paidCost, feedUsed: paidCost ? 0 : farm.animals.length, at: now });
    saveDB(db);
    await reply('🌿 تم إطعام الحيوانات. يمكن جمع المنتجات بعد 6 ساعات.\n🌾 مخزون الأعلاف: ' + farm.feed); return true;
  }

  if (text === '.منتجات الحيوانات' || text === '.جمع المنتجات') {
    const now = Date.now();
    let total = 0, count = 0;
    const lines = [];
    for (const animal of farm.animals) {
      const type = animalType(animal.animalId);
      if (!type || !animal.fedAt || now - animal.fedAt < 6 * 60 * 60 * 1000 || animal.productAt >= animal.fedAt) continue;
      farm.products[type.product] = Number(farm.products[type.product] || 0) + 1;
      animal.productAt = animal.fedAt;
      lines.push(type.product + ' من ' + type.id);
      count++;
      total += type.productPrice;
    }
    if (!count) { await reply('لا توجد منتجات حيوانية جاهزة. أطعم الحيوانات وانتظر 6 ساعات.'); return true; }
    farm.log.push({ action: 'animal-products', count, total, at: now });
    saveDB(db);
    await reply('🥛 تم جمع المنتجات: ' + lines.join('، ') + '\n📦 أضيفت إلى مخزن المزرعة. استخدم .بيع منتجات الحيوانات لبيعها مقابل ' + money(total) + '.'); return true;
  }

  if (text === '.بيع منتجات الحيوانات') {
    let total = 0, count = 0;
    for (const animal of ANIMALS) {
      const amount = Number(farm.products[animal.product] || 0);
      total += amount * animal.productPrice; count += amount; farm.products[animal.product] = 0;
    }
    if (!count) { await reply('لا توجد منتجات حيوانية جاهزة للبيع.'); return true; }
    user.wallet = Number(user.wallet || 0) + total;
    farm.log.push({ action: 'sell-animal-products', count, total, at: Date.now() });
    saveDB(db);
    await reply('💰 تم بيع ' + count + ' من المنتجات الحيوانية مقابل ' + money(total) + '.'); return true;
  }

  if (text === '.تطوير المزرعة' || text === '.توسعة الأرض') {
    const upgrading = text === '.تطوير المزرعة';
    if (upgrading && farm.level >= 10) {
      await reply('وصلت المزرعة إلى المستوى الأقصى (10).');
      return true;
    }
    if (!upgrading && farm.land >= 100) {
      await reply('وصلت مساحة الأرض إلى الحد الأقصى (100).');
      return true;
    }
    const cost = Math.round(5000 * farm.level * (upgrading ? 1 : 1.5));
    if (!debit(user, cost)) {
      await reply('رصيد المحفظة غير كافٍ. التكلفة: ' + money(cost));
      return true;
    }
    if (upgrading) farm.level += 1;
    else farm.land = Math.min(100, farm.land + 2);
    farm.log.push({ action: upgrading ? 'upgrade' : 'expand', at: Date.now(), cost });
    saveDB(db);
    await reply('⬆️ تم تحديث المزرعة بنجاح.\n⭐ المستوى: ' + farm.level + '\n🌱 مساحة الأرض: ' + farm.land);
    return true;
  }

  if (text === '.أدوات المزرعة') {
    const tools=[{id:'watering-can',name:'مرش ماء',price:500,emoji:'💧'},{id:'fertilizer',name:'سماد عضوي',price:350,emoji:'🌿'},{id:'tractor',name:'جرار صغير',price:3000,emoji:'🚜'}];
    farm.tools||={};
    await reply('🧰 أدوات المزرعة\n'+tools.map(tool=>tool.emoji+' '+tool.name+' — '+money(tool.price)+(farm.tools[tool.id]?' — تمتلكها':'')).join('\n')+'\nللشراء: .شراء أداة اسم الأداة');
    return true;
  }

  if (text.startsWith('.شراء أداة ')) {
    const tools=[{id:'watering-can',name:'مرش ماء',price:500},{id:'fertilizer',name:'سماد عضوي',price:350},{id:'tractor',name:'جرار صغير',price:3000}];
    const name=text.slice('.شراء أداة '.length).trim();
    const tool=tools.find(item=>normalize(item.name)===normalize(name));
    if(!tool){await reply('الأداة غير معروفة. استخدم .أدوات المزرعة.');return true;}
    farm.tools||={};
    if(farm.tools[tool.id]){await reply('أنت تمتلك هذه الأداة بالفعل.');return true;}
    if(!debit(user,tool.price)){await reply('رصيدك غير كافٍ. التكلفة: '+money(tool.price));return true;}
    farm.tools[tool.id]=true;farm.log.push({action:'buy-tool',tool:tool.id,cost:tool.price,at:Date.now()});saveDB(db);
    await reply('✅ اشتريت '+tool.name+' مقابل '+money(tool.price)+'.');return true;
  }

  if (text === '.طقس المزرعة') {
    const weather=['☀️ مشمس','⛅ غائم جزئيًا','🌧️ ممطر','🌬️ عاصف'];
    const day=Math.floor(Date.now()/86400000),index=(day+String(sender).length)%weather.length;
    await reply('🌦️ طقس المزرعة الافتراضي اليوم: '+weather[index]+'\nهذه حالة داخل اللعبة وليست نشرة طقس حقيقية.');
    return true;
  }

  if (text === '.مهام المزرعة' || text === '.مكافأة المزرعة') {
    const dayKey=new Date().toISOString().slice(0,10);
    const today=farm.log.filter(entry=>new Date(entry.at).toISOString().slice(0,10)===dayKey);
    const planted=today.some(entry=>entry.action==='plant');
    const harvested=today.some(entry=>entry.action==='harvest');
    const cared=today.some(entry=>entry.action==='feed'||entry.action==='water');
    const completed=[planted,harvested,cared].filter(Boolean).length;
    if(text==='.مهام المزرعة'){
      await reply('📋 مهام المزرعة اليومية\n'+(planted?'✅':'⬜')+' زراعة محصول\n'+(harvested?'✅':'⬜')+' حصاد محصول\n'+(cared?'✅':'⬜')+' ري المحاصيل أو إطعام الحيوانات\nالتقدم: '+completed+'/3\nالمكافأة: 150 ج + 25 خبرة عند إكمال مهمتين على الأقل.');
      return true;
    }
    farm.dailyTaskClaims||={};
    if(farm.dailyTaskClaims[dayKey]){await reply('استلمت مكافأة مهام المزرعة اليوم بالفعل.');return true;}
    if(completed<2){await reply('أكمل مهمتين على الأقل أولًا. تقدمك الحالي: '+completed+'/3.');return true;}
    farm.dailyTaskClaims[dayKey]=Date.now();user.wallet=Number(user.wallet||0)+150;user.xp=Number(user.xp||0)+25;
    farm.log.push({action:'daily-task-reward',amount:150,xp:25,at:Date.now()});saveDB(db);
    await reply('🎁 استلمت مكافأة المزرعة: 150 ج و25 خبرة.');return true;
  }

  if (text === '.إحصائيات المزرعة') {
    const counts={plant:0,harvest:0,'sell-crops':0,'buy-animal':0,'animal-products':0};
    for(const entry of farm.log) if(Object.hasOwn(counts,entry.action)) counts[entry.action]+=Number(entry.count||1);
    await reply('📊 إحصائيات المزرعة\n🌱 عمليات الزراعة: '+counts.plant+'\n🌾 المحاصيل المحصودة: '+counts.harvest+'\n💰 عمليات بيع المحاصيل: '+counts['sell-crops']+'\n🐾 الحيوانات المشتراة: '+counts['buy-animal']+'\n🥛 مرات جمع المنتجات: '+counts['animal-products']+'\n⭐ مستوى المزرعة: '+farm.level);
    return true;
  }

  if (text === '.دخل المزرعة') {
    const crops = farm.crops.length, animals = farm.animals.length;
    await reply('📊 دخل المزرعة الافتراضي\n🌾 محاصيل قيد النمو: ' + crops + '\n🐾 حيوانات منتجة: ' + animals + '\n📦 قيمة المنتجات المخزنة: ' + money(CROPS.reduce((sum,c) => sum + c.price * Number(farm.products[c.id] || 0), 0)) + '\n💡 استخدم .بيع المحصول لبيع المحاصيل المخزنة.');
    return true;
  }

  if (text === '.سجل المزرعة') {
    const lines = ['📜 『 سجل المزرعة 』'];
    if (!farm.log.length) lines.push('لا توجد عمليات مسجلة.');
    else for (const entry of farm.log.slice(-12).reverse()) lines.push('• ' + entry.action + ' — ' + new Date(entry.at).toLocaleString('ar'));
    await reply(lines.join('\n')); return true;
  }


  if (['.شراء بذور','.زراعة','.شراء حيوان','.شراء أداة'].includes(text)) {
    const usage = {
      '.شراء بذور': 'استخدم: .شراء بذور قمح 5',
      '.زراعة': 'استخدم: .زراعة قمح',
      '.شراء حيوان': 'استخدم: .شراء حيوان دجاجة',
      '.شراء أداة': 'استخدم: .شراء أداة مرش ماء'
    };
    await reply(usage[text]);
    return true;
  }

  return false;
}
