// Чужая страница не должна показывать запись внутри себя и подставлять под нажатие кнопку «Открыть»
if (self !== top) { document.documentElement.textContent = ""; throw new Error("framed"); }
const $ = id => document.getElementById(id);
const dec = new TextDecoder(), root = $("root");
function esc(s){ return String(s==null?"":s).replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c])); }
function unb64(s){ const b=atob(s); const u=new Uint8Array(b.length); for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i); return u; }
function fromUrl64(s){ s=s.replace(/-/g,"+").replace(/_/g,"/"); while(s.length%4)s+="="; return s; }
const TYPE={login:"Пароль",note:"Заметка",card:"Карта",wifi:"Wi-Fi",doc:"Документ",crypto:"Криптокошелёк",key:"Ключ",bank:"Счёт",contact:"Контакт",custom:"Своё",loyalty:"Скидочная карта",event:"Событие"};
const FLABEL={kind:"Вид документа",fio:"ФИО",number:"Серия и номер",issuer:"Кем выдан",issued:"Дата выдачи",expires:"Действует до",network:"Сеть",address:"Адрес",seed:"Сид-фраза",wpass:"Пароль кошелька",product:"Программа или сервис",key:"Ключ",email:"Email",holder:"Получатель",account:"Номер счёта",bik:"БИК",corr:"Корр. счёт",inn:"ИНН",relation:"Кем приходится",phone:"Телефон"};
const REP={daily:"Каждый день",weekdays:"По будням",weekly:"Каждую неделю",monthly:"Каждый месяц",yearly:"Каждый год"};
/* Штрихкод скидочной карты (EAN-13 / EAN-8 / Code 128) — копия логики из loyalty.js, страница работает отдельно */
const C128=["212222","222122","222221","121223","121322","131222","122213","122312","132212","221213","221312","231212","112232","122132","122231","113222","123122","123221","223211","221132","221231","213212","223112","312131","311222","321122","321221","312212","322112","322211","212123","212321","232121","111323","131123","131321","112313","132113","132311","211313","231113","231311","112133","112331","132131","113123","113321","133121","313121","211331","231131","213113","213311","213131","311123","311321","331121","312113","312311","332111","314111","221411","431111","111224","111422","121124","121421","141122","141221","112214","112412","122114","122411","142112","142211","241211","221114","413111","241112","134111","111242","121142","121241","114212","124112","124211","411212","421112","421211","212141","214121","412121","111143","111341","131141","114113","114311","411113","411311","113141","114131","311141","411131","211412","211214","211232","2331112"];
const EL=["0001101","0011001","0010011","0111101","0100011","0110001","0101111","0111011","0110111","0001011"],EG=["0100111","0110011","0011011","0100001","0011101","0111001","0000101","0010001","0001001","0010111"],ER=["1110010","1100110","1101100","1000010","1011100","1001110","1010000","1000100","1001000","1110100"],EP=["LLLLLL","LLGLGG","LLGGLG","LLGGGL","LGLLGG","LGGLLG","LGGGLL","LGLGLG","LGLGGL","LGGLGL"];
function eanOk(d){ if(!/^\d{8}$|^\d{13}$/.test(d))return false; const n=d.split("").map(Number),c=n.pop(); const s=n.reverse().reduce((a,v,i)=>a+v*(i%2?1:3),0); return (10-s%10)%10===c; }
function barcodeSvg(num,fmt){ const d=String(num||"").replace(/\s/g,""); let b="";
  if(fmt==="qr") return "";
  if(eanOk(d)&&d.length===13&&fmt!=="code128"){ const p=EP[+d[0]]; b="101"; for(let i=1;i<=6;i++)b+=(p[i-1]==="L"?EL:EG)[+d[i]]; b+="01010"; for(let i=7;i<=12;i++)b+=ER[+d[i]]; b+="101"; }
  else if(eanOk(d)&&d.length===8&&fmt!=="code128"){ b="101"; for(let i=0;i<4;i++)b+=EL[+d[i]]; b+="01010"; for(let i=4;i<8;i++)b+=ER[+d[i]]; b+="101"; }
  else { const c=[]; if(/^\d+$/.test(d)&&d.length%2===0&&d.length>=4){ c.push(105); for(let i=0;i<d.length;i+=2)c.push(+d.slice(i,i+2)); } else { c.push(104); for(const ch of d){ const v=ch.charCodeAt(0)-32; if(v<0||v>94)return ""; c.push(v);} }
    let s=c[0]; for(let i=1;i<c.length;i++)s+=c[i]*i; c.push(s%103,106); c.forEach(x=>[...C128[x]].forEach((w,i)=>b+=(i%2?"0":"1").repeat(+w))); }
  const q=10,W=b.length+q*2; let r="",i=0; while(i<b.length){ if(b[i]==="1"){ let j=i; while(b[j]==="1")j++; r+='<rect x="'+(i+q)+'" y="0" width="'+(j-i)+'" height="60"/>'; i=j; } else i++; }
  return '<svg viewBox="0 0 '+W+' 60" preserveAspectRatio="none" class="bc-svg">'+r+'</svg>'; }
function msg(t){ root.innerHTML = '<div class="msg">'+esc(t)+'</div>'; }
// Ссылку делаем кликабельной только для http/https. Иначе (javascript:, data: и пр.) — показываем как обычный текст, без <a>.
function safeU(u){ u=String(u||"").trim(); try{ const x=new URL(u); return (x.protocol==="https:"||x.protocol==="http:")?x.href:""; }catch(_){ return ""; } }
function row(k,v,opts){ opts=opts||{};
  const vid='v'+Math.random().toString(36).slice(2);
  const masked = opts.secret;
  const shown = masked ? "••••••••••••" : v;
  return '<div class="field"><div><div class="k">'+esc(k)+'</div><div class="v'+(opts.mono?' mono':'')+'" id="'+vid+'" data-real="'+esc(v)+'" data-masked="'+(masked?1:0)+'">'+
    (opts.link && safeU(v) ? '<a href="'+esc(safeU(v))+'" target="_blank" rel="noopener noreferrer">'+esc(v.replace(/^https?:\/\//,''))+'</a>' : esc(shown))+'</div></div>'+
    '<div style="display:flex;gap:6px">'+(masked?'<button data-show="'+vid+'">Показать</button>':'')+'<button data-copy="'+vid+'">Копировать</button></div></div>';
}
async function main(){
  const frag = location.hash.slice(1);
  if(!frag){ msg("Ссылка неполная. Откройте полную ссылку целиком."); return; }
  let obj;
  try{ obj = JSON.parse(atob(fromUrl64(frag))); }catch(e){ msg("Не удалось прочитать ссылку."); return; }
  if(obj.o){ // одноразовая: шифротекст лежит на сервере и удаляется при первом открытии
    if(!/^https:\/\/[a-z0-9.-]+\.workers\.dev$/i.test(obj.w||"")){ msg("Не удалось прочитать ссылку."); return; }
    root.innerHTML = '<div class="card"><h1>Одноразовая ссылка</h1><p class="type">Запись можно открыть только один раз. После открытия ссылка сгорит — сохраните нужное сразу.</p><button id="once-go" class="join">Открыть (только один раз)</button></div>';
    await new Promise(r => $("once-go").onclick = r);
    msg("Загружаю…");
    try{
      const r = await fetch(obj.w + "/s?s=" + encodeURIComponent(obj.s), {cache:"no-store", referrerPolicy:"no-referrer"});
      if(!r.ok){ msg(r.status===404 ? "Ссылка уже открыта или истекла." : "Сервер недоступен, попробуйте позже."); return; }
      const d = await r.json(); obj.iv = d.data.iv; obj.ct = d.data.ct;
    }catch(e){ msg("Сервер недоступен, попробуйте позже."); return; }
    try{ history.replaceState(null, "", location.pathname); }catch(_){}
  }
  try{
    const key = await crypto.subtle.importKey("raw", unb64(obj.k), {name:"AES-GCM"}, false, ["decrypt"]);
    const pt = await crypto.subtle.decrypt({name:"AES-GCM", iv:unb64(obj.iv)}, key, unb64(obj.ct));
    const p = JSON.parse(dec.decode(pt));
    if(p.exp && Date.now() > p.exp){ msg("Срок действия ссылки истёк."); return; }
    let h = '<div class="warn">Эту запись вам отправили по ссылке. Любой, у кого есть ссылка, видит то же самое. Не пересылайте её дальше.</div><div class="card">';
    h += '<h1>'+esc(p.t||"Без названия")+'</h1><p class="type">'+esc(TYPE[p.ty]||p.ty||"")+(obj.o?' · одноразовая, ссылка уже сгорела':(p.exp?' · до '+new Date(p.exp).toLocaleString():''))+'</p>';
    if(p.login) h += row(p.ty==="card"?"Владелец":"Логин", p.login);
    if(p.url) h += row("Сайт", p.url, {link:true});
    if(p.pass) h += row(p.ty==="card"?"PIN":"Пароль", p.pass, {secret:true, mono:true});
    if(p.totp) h += row("Ключ 2FA", p.totp, {secret:true, mono:true});
    if(p.ty==="loyalty" && p.f && p.f.num){
      const svg = barcodeSvg(p.f.num, p.f.fmt);
      if(svg) h += '<div class="bc">'+svg+'<div class="bc-n">'+esc(p.f.num)+'</div></div>';
      h += row("Номер карты", p.f.num, {mono:true});
      if(p.f.holder) h += row("Владелец", p.f.holder);
    } else if(p.f) for(const k in p.f){ if(p.f[k]) h += row(FLABEL[k]||k, p.f[k]); }
    if(p.ev){
      const e=p.ev, d=s=>{ const m=/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(s||""); return m?new Date(+m[1],+m[2]-1,+m[3],+(m[4]||0),+(m[5]||0)):null; };
      const S=d(e.start), E=d(e.end), fd=x=>x.toLocaleDateString("ru-RU",{weekday:"long",day:"numeric",month:"long",year:"numeric"}), ft=x=>x.toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"});
      if(S) h += row("Когда", e.allDay ? fd(S)+(E&&+E!==+S?" – "+fd(E):"")+", весь день" : fd(S)+", "+ft(S)+(E?" – "+(E.toDateString()===S.toDateString()?"":fd(E)+", ")+ft(E):""));
      if(e.repeat && e.repeat!=="none") h += row("Повтор", (REP[e.repeat]||e.repeat)+(e.until?" до "+e.until:""));
      if(e.location) h += row("Место", e.location);
      if(e.meet){ const mu=safeU(e.meet); if(mu) h += '<a class="join" href="'+esc(mu)+'" target="_blank" rel="noopener noreferrer">Подключиться к встрече</a>'; h += row("Ссылка на встречу", e.meet, {link:true}); }
    }
    if(p.custom) p.custom.forEach(c => { if(c.k||c.v) h += row(c.k||"Поле", c.v, {secret:!!c.s}); });
    if(p.note) h += row("Заметки", p.note);
    h += '</div>';
    root.innerHTML = h;
  }catch(e){ msg("Не удалось расшифровать. Ссылка повреждена или ключ неверный."); }
}
root.addEventListener("click", async e => {
  const sh = e.target.closest("[data-show]"), cp = e.target.closest("[data-copy]");
  if(sh){ const el=$(sh.dataset.show); const m=el.dataset.masked==="1"; if(m){ el.textContent=el.dataset.real; el.dataset.masked="2"; sh.textContent="Скрыть"; } else { el.textContent="••••••••••••"; el.dataset.masked="1"; sh.textContent="Показать"; } }
  if(cp){ const el=$(cp.dataset.copy); try{ await navigator.clipboard.writeText(el.dataset.real); cp.textContent="Скопировано"; setTimeout(()=>cp.textContent="Копировать",1200); }catch(_){} }
});
main();
