'use strict';
(() => {
  const paths = {
    menu:'M3 5h18M3 12h18M3 19h18', search:'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M16 16l6 6',
    refresh:'M20 5v6h-6M20 11a8 8 0 1 0-2 7', close:'M5 5l14 14M19 5 5 19',
    compact:'M4 3h16v7H4zM4 14h16v7H4z', expand:'M3 9V3h6m6 0h6v6m0 6v6h-6M9 21H3v-6',
    up:'M5 11l7-7 7 7M12 4v16', more:'M12 5h.02M12 12h.02M12 19h.02',
    eye:'M2 12Q12-3 22 12 12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
    save:'M6 3h12v18l-6-4-6 4z', comment:'M20 11a8.7 8.7 0 0 1-11 8l-6 2 2-5a8.6 8.6 0 1 1 15-5Z',
    share:'M13 4l9 8-9 8v-5q-7 0-11 5 1-11 11-11z',
    heart:'M12 21S2 14 2 8a5 5 0 0 1 10-1A5 5 0 0 1 22 8c0 6-10 13-10 13Z',
    hide:'M3 3l18 18M9 5q7-2 13 7l-3 4M5 7l-3 5q6 9 14 6M10 10q-3 4 4 4',
    add:'M12 4v16M4 12h16', check:'M4 13l5 5L20 6',
    folder:'M2 6q0-2 2-2h6l3 3h7q2 0 2 2v9q0 2-2 2H4q-2 0-2-2Z',
    link:'M8 11l-3 3a4 4 0 1 0 5 6l4-4M16 13l4-4a4 4 0 1 0-6-5l-4 4M9 15l6-6',
    color:'M12 2A10 10 0 0 0 12 22c5 0-3-6 4-6 10 0 6-14-4-14ZM7 10h.2M12 7h.2M17 10h.2',
    language:'M2 5h13M8 2v3M5 9q2 6 7 8M12 5Q10 15 2 18M13 21l5-12 5 12M15 17h6',
    exit:'M10 4H4v16h6M10 12h12m-5-5 5 5-5 5', play:'M7 4l13 8-13 8Z',
    copy:'M8 8h11v12H8zM5 16H3V4h12v2',
    prev:'M15 5l-7 7 7 7', next:'M9 5l7 7-7 7', pause:'M7 5h3v14H7zM14 5h3v14h-3z',
    rotate:'M4 10a8.4 8.4 0 1 1 1.4 7M4 4v6h6',
    zoomIn:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0M15 15l6 6M7 10h6M10 7v6',
    zoomOut:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0M15 15l6 6M7 10h6',
    contract:'M3 9h6V3m6 0v6h6M3 15h6v6m6 0v-6h6',
    volume:'M3 9h4l5-4v14l-5-4H3zM16 9q3 3 0 6M19 6q6 6 0 12',
    muted:'M3 9h4l5-4v14l-5-4H3zM16 10l5 5M21 10l-5 5'
  };
  function icon(name) {
    const ns='http://www.w3.org/2000/svg', svg=document.createElementNS(ns,'svg'), path=document.createElementNS(ns,'path');
    svg.setAttribute('viewBox','0 0 24 24'); svg.setAttribute('aria-hidden','true');
    for (const [k,v] of Object.entries({d:paths[name],fill:'none',stroke:'currentColor','stroke-width':name==='more'?3.5:1.9,'stroke-linecap':'round','stroke-linejoin':'round'})) path.setAttribute(k,v);
    svg.append(path); return svg;
  }
  function el(tag, cls='', text='') {
    const node=document.createElement(tag); if (cls) node.className=cls;
    if (text !== '') node.textContent=text; return node;
  }
  const modal=document.querySelector('#modal');
  const notice=document.querySelector('#toast'); let timer;
  function toast(text) {
    clearTimeout(timer); (modal.open?modal:document.body).append(notice);
    notice.textContent=text; notice.hidden=false;
    timer=setTimeout(()=>notice.hidden=true,3800);
  }
  function safe(handler) {
    return async function(e) { try { return await handler.call(this,e); } catch (error) { toast(error.message || String(error)); } };
  }
  function button(label, handler, cls='') {
    const b=el('button',cls,label); b.type='button'; b.onclick=safe(async e=>{
      if (b.disabled || b.dataset.busy) return;
      b.dataset.busy='1';
      try { await handler.call(b,e); } finally { delete b.dataset.busy; }
    }); return b;
  }
  function action(name, label, handler, cls='', text='') {
    const b=button(text,handler,cls); b.prepend(icon(name)); b.title=label; b.setAttribute('aria-label',label); return b;
  }
  function close() {
    document.body.append(notice); modal.close(); modal.replaceChildren(); modal.className='';
  }
  function sheet(title) {
    if(modal.open) close();
    const head=el('div','modalhead',title), body=el('div','sheet'); head.id='modal-title';
    head.append(action('close','Закрыть',close)); modal.append(head,body); modal.showModal(); modal.scrollTop=0; return body;
  }
  modal.oncancel=e=>{ e.preventDefault(); close(); };
  modal.onclick=e=>{ if(e.target===modal){const r=modal.getBoundingClientRect(); if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close();} };
  function link(url, label) {
    try {
      const target=new URL(url);
      if (['http:','https:'].includes(target.protocol) && !target.username && !target.password) {
        const a=el('a','',label); a.href=target.href; a.rel='noopener noreferrer';
        if(target.hostname==='t.me' && target.pathname.startsWith('/addtheme/')){
          a.onclick=e=>{e.preventDefault();settingsUI.cloudTheme(target.href);};
        }
        return a;
      }
    } catch { /* malformed URL: leave as text */ }
    return el('span','',label);
  }
  // TDLib offsets and JavaScript string indexes are both UTF-16 code units.
  function formatted(value) {
    const root=el('div','formatted'), text=value?.text || ''; root.dir='auto';
    const tags={Bold:'strong',Italic:'em',Underline:'u',Strikethrough:'s',Code:'code',Pre:'pre',PreCode:'pre',BlockQuote:'blockquote',ExpandableBlockQuote:'blockquote'};
    const stack=[{node:root,end:text.length}]; let at=0;
    function advance(to) {
      while(at<to) {
        const top=stack.at(-1), end=Math.min(top.end,to);
        top.node.append(text.slice(at,end)); at=end;
        if(at===top.end && stack.length>1)stack.pop();
      }
      while(stack.length>1 && stack.at(-1).end===at)stack.pop();
    }
    for(const entity of [...(value?.entities||[])].sort((a,b)=>a.offset-b.offset||b.length-a.length)) {
      const {offset,length,type}=entity, end=offset+length;
      if(offset<at||length<=0||end>text.length||!type)continue;
      advance(offset); if(end>stack.at(-1).end)continue;
      const kind=type['@type'].replace('textEntityType',''), part=text.slice(offset,end); let n;
      if(tags[kind]) n=el(tags[kind]);
      else if(kind==='Spoiler') { n=el('span','spoiler'); n.onclick=()=>n.classList.remove('spoiler'); }
      else if(kind==='TextUrl'||kind==='Url'||kind==='Mention') {
        const url=kind==='TextUrl'?type.url:kind==='Mention'?'https://t.me/'+part.slice(1):/^[a-z]+:/i.test(part)?part:'https://'+part;
        n=link(url,''); if(kind==='TextUrl')n.title=url;
      } else continue;
      stack.at(-1).node.append(n); stack.push({node:n,end});
    }
    advance(text.length); return root;
  }
  const chats=new Map();
  function chat(id) {
    if (!chats.has(id)) chats.set(id,td('getChat',{chat_id:id}).catch(err=>{chats.delete(id); throw err;}));
    return chats.get(id);
  }
  const users=new Map();
  function user(id) {
    if (!users.has(id)) {
      // Bound the session cache: full user objects are heavy.
      if (users.size>=500) users.delete(users.keys().next().value);
      users.set(id,td('getUser',{user_id:id}).catch(err=>{users.delete(id); throw err;}));
    }
    return users.get(id);
  }
  function initials(name) {
    const words=String(name||'').trim().split(/\s+/).filter(Boolean);
    // Index code points, not UTF-16 units: names often start with an emoji.
    const a=[...(words[0]||'')], b=[...(words[1]||'')];
    return ((a[0]||'')+(b[0]||a[1]||'')).toUpperCase()||'?';
  }
  function hue(seed) {
    let h=0; const s=String(seed);
    for (let i=0;i<s.length;i++) h=(h*31+s.charCodeAt(i))>>>0;
    return h%360;
  }
  // One avatar renderer for posts, comments, chat pickers and the viewer header.
  function avatar(name, seed, size=42) {
    const node=el('span','avatar'); node.style.width=node.style.height=size+'px';
    node.style.fontSize=Math.round(size*0.4)+'px';
    node.style.backgroundColor=`hsl(${hue(seed)},54%,55%)`;
    node.append(el('span','avatar-initials',initials(name)));
    return node;
  }
  function fillAvatar(node, photo) {
    if (!node || !photo) return;
    posts.loadAvatar(node, photo);
  }
  function reset() { chats.clear(); users.clear(); }
  window.ui={icon,el,toast,button,action,sheet,close,safe,link,formatted,chat,user,avatar,fillAvatar,initials,hue,reset,invalidate:id=>chats.delete(id)};
  themes.init();
})();
