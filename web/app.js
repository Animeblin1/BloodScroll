'use strict';
(() => {
  const {el,button,safe,icon,toast}=ui;
  const $=id=>document.getElementById(id);
  const stream=$('stream'),end=$('end'),input=$('search').querySelector('input');
  if(window.chrome?.webview&&!window.Android){
    document.body.classList.add('windows');
    const command=window.windowCommand=(action,edge)=>chrome.webview.postMessage(JSON.stringify({'@type':'windowCommand',action,edge}));
    // The WebView is a child HWND: the parent never receives its WM_NCHITTEST.
    // Send only Windows HTLEFT..HTBOTTOMRIGHT; the OS handles the actual drag.
    let canResize=true;
    const cursors=['ew','ew','ns','nwse','nesw','ns','nesw','nwse'];
    function edgeAt(e){
      if(!canResize || e.pointerType==='touch')return 0;
      const {clientX:x,clientY:y}=e, w=innerWidth,h=innerHeight;
      const side=x<6?-1:x>=w-6?1:0, vertical=y<6?-1:y>=h-6?1:0;
      if(!side&&!vertical)return 0;
      if(y<12 && (x<12||x>=w-12))return x<12?13:14;
      if(y>=h-12 && (x<12||x>=w-12))return x<12?16:17;
      return vertical<0?12:vertical>0?15:side<0?10:11;
    }
    function cursor(edge){
      const root=document.documentElement;
      if(edge)root.style.setProperty('--resize-cursor',cursors[edge-10]+'-resize');
      root.classList.toggle('resizing-edge',!!edge);
    }
    addEventListener('pointermove',e=>cursor(edgeAt(e)),true);
    document.addEventListener('pointerleave',()=>cursor(0));
    addEventListener('pointerdown',e=>{
      const hit=edgeAt(e);
      if(!hit||e.button!==0)return;
      e.preventDefault();e.stopImmediatePropagation();
      command('resize',hit);
    },true);
    chrome.webview.addEventListener?.('message',({data})=>{
      if(data?.['@type']!=='windowState')return;
      canResize=!data.maximized&&!data.fullscreen;
      if(!canResize)cursor(0);
      $('win-max').classList.toggle('maximized',data.maximized);
      $('win-max').setAttribute('aria-label',data.maximized?'Восстановить окно':'Развернуть окно');
      viewer.windowState(data.fullscreen);
    });
    $('connection').classList.add('idle');
    $('win-min').onclick=()=>command('minimize');
    $('win-max').onclick=()=>command('maximize');
    $('win-close').onclick=()=>command('close');
    $('titlebar').addEventListener('pointerdown',e=>{
      if(e.button!==0||e.target.closest('button'))return;
      command('drag');
    });
  }
  const pending=new Map();let seq=0, clientEpoch=0, authorized=false, page, lastRead=null, readTimer;
  const app=window.app={options:{},folders:[],chatThemes:[],hidden:new Set(),recommended:true,me:null,
    resume:localStorage.getItem('bloodscroll.resume')==='true',markRead,hide,toggleLayout,reload};
  const activeOptions={};
  function request(type,fields={}){
    const id=String(++seq), json=JSON.stringify({...fields,'@type':type,'@extra':id});
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{pending.delete(id);reject(Error('Telegram не ответил вовремя.'));},type==='downloadFile'?180000:45000);
      pending.set(id,{resolve,reject,timer});
      try {
        if(window.Android) Android.send(json);
        else if(window.chrome?.webview) chrome.webview.postMessage(json);
        else throw Error('Для подключения к Telegram запустите приложение BloodScroll.');
      } catch(e){pending.delete(id);clearTimeout(timer);reject(e);}
    });
  }
  window.td=request;
  function reset(){
    clientEpoch++; authorized=false; page=null; clearTimeout(readTimer);lastRead=null;
    posts.clear();ui.reset();ui.close();app.me=null;app.folders=[];app.chatThemes=[];app.options={};app.hidden.clear();
    for(const k of Object.keys(activeOptions))delete activeOptions[k];
    input.value='';showSearch(false);$('news').hidden=true;stream.replaceChildren();end.replaceChildren();
  }
  function authorization(state){
    if(state['@type']==='authorizationStateClosed'){
      reset();
      for(const {timer,reject} of pending.values()){clearTimeout(timer);reject(Error('Сеанс завершён'));}
      pending.clear();
    }
    if(state['@type']==='authorizationStateLoggingOut'){reset();auth.forget();}
    auth.show(state);
  }
  window.receiveTD=raw=>{
    const u=typeof raw==='string'?JSON.parse(raw):raw;
    const entry=pending.get(u['@extra']);
    if(entry){
      pending.delete(u['@extra']); clearTimeout(entry.timer);
      if(u['@type']==='error')entry.reject(Object.assign(Error(u.message),{code:u.code}));else entry.resolve(u);return;
    }
    switch(u['@type']){
      case 'updateAuthorizationState':authorization(u.authorization_state);break;
      case 'updateOption':activeOptions[u.name]=u.value.value;break;
      case 'updateNewsfeedSettings':app.options=u.settings;layout();break;
      case 'updateNewsfeedReadPosition':lastRead=u.read_position;break;
      case 'updateChatFolders':app.folders=u.chat_folders;break;
      case 'updateEmojiChatThemes':app.chatThemes=u.chat_themes;break;
      case 'updateChatPhoto':case 'updateChatTitle':ui.invalidate(u.chat_id);break;
      case 'updateMessageInteractionInfo':case 'updateMessageContent':posts.update(u);break;
      case 'updateDeleteMessages':if(!u.from_cache)posts.deleted(u);break;
      case 'updateMessageSendFailed':toast('Не удалось отправить сообщение: '+u.error.message);break;
      case 'updateFile':dispatchEvent(new CustomEvent('blood-file',{detail:u.file}));break;
      case 'updateConnectionState':
        $('connection').classList.toggle('idle',u.state['@type']==='connectionStateReady');
        $('connection').textContent=({connectionStateReady:'BloodScroll',connectionStateConnecting:'Подключение…',connectionStateUpdating:'Обновление…',connectionStateWaitingForNetwork:'Ожидание сети…'})[u.state['@type']]||'Подключение…'; break;
    }
  };
  function layout(){
    $('news').classList.toggle('expanded',!!app.options.use_expanded_view);
    $('layout').replaceChildren(icon(app.options.use_expanded_view?'compact':'expand'));
  }
  async function toggleLayout(){
    const use_expanded_view=!app.options.use_expanded_view;
    await td('setNewsfeedExpandedView',{use_expanded_view});app.options.use_expanded_view=use_expanded_view;layout();
  }
  const position=m=>({'@type':'newsfeedPosition',date:m.date,chat_id:m.chat_id,message_id:m.id});
  function markRead(m){
    if(!authorized || app.recommended || page?.query)return;
    if(lastRead && !feed.feed_after(m.date,BigInt(m.chat_id),BigInt(m.id),lastRead.date,BigInt(lastRead.chat_id),BigInt(lastRead.message_id)))return;
    lastRead=position(m);clearTimeout(readTimer);
    readTimer=setTimeout(()=>td('readNewsfeed',{position:lastRead}).catch(()=>{}),400);
  }
  function hide(chatId){
    app.hidden.add(chatId);
    if(page.recommended)for(const card of page.cards)if(card.messages[0]?.chat_id===chatId)posts.remove(card);
  }
  async function readPage(p,kind){
    if(kind===3)return td('searchRecommendedNewsfeed',{query:p.query,limit:30});
    if(kind===1||kind===5)return td('getRecommendedNewsfeed',{refresh:kind===5,limit:30});
    if(kind===4)return {messages:p.searchPool.filter(m=>{
      const c=m.content;
      return [c.text?.text,c.caption?.text,c.poll?.question?.text,c.link_preview?.title].some(t=>t?.toLocaleLowerCase().includes(p.query.toLocaleLowerCase()));
    })};
    return td('getNewsfeed',{from_position:p.cursor,from_read_position:kind===6,offset:0,limit:30});
  }
  function appendPage(p,data){
    let total=0, added=0, group, last;
    // An album can straddle a page boundary: continue the previous card, don't split it.
    const tail=p.cards.at(-1);
    if(tail?.node.isConnected&&BigInt(tail.messages.at(-1)?.media_album_id||0)!==0n){group=tail;last=tail.messages.at(-1);}
    const add=(m,rank)=>{
      if(!m?.content)return;
      total++;last=m;
      const key=posts.id(m),prev=group?.messages[0];
      const how=feed.feed_card(BigInt(m.chat_id),BigInt(m.media_album_id||0),BigInt(prev?.chat_id||0),BigInt(prev?.media_album_id||0),p.seen.has(key),p.recommended&&app.hidden.has(m.chat_id));
      if(!how)return;
      p.seen.add(key);added++;
      if(how===2){if(group.node)posts.extend(group,m);else group.messages.push(m);return;}
      const rec=data.recommendation_id!=null?{'@type':'newsfeedRecommendation',recommendation_id:data.recommendation_id,rank}:null;
      group={messages:[m],rec};groups.push(group);
    };
    const groups=[];
    if(p.recommended){
      for(const item of data.items||[]){
        if(item['@type']==='newsfeedItemInterestCategories'){if(!p.interests){groups.push(null);p.interests=true;}group=null;continue;}
        if(item.message)add(item.message,item.recommendation_rank);
        else for(const [i,m] of (item.messages||[]).entries())add(m,item.first_recommendation_rank+i);
      }
    } else for(const m of data.messages||[])add(m,0);
    for(const group of groups){
      if(!group){stream.append(button('Выбрать интересы',settingsUI.interests,'post row active'));continue;}
      const card=posts.create(group.messages,p.recommended,group.rec);p.cards.push(card);stream.append(card.node);
    }
    const moved=last && (!p.cursor||p.cursor.chat_id!==last.chat_id||p.cursor.message_id!==last.id);
    if(last)p.cursor=position(last);return {total,added,moved:!!moved};
  }
  function bottom(){return end.getBoundingClientRect().top<innerHeight+400;}
  async function more(manual=false){
    const p=page;
    if(!authorized||!p||p.busy||p.done||(!manual&&p.paused))return;
    p.busy=true;p.paused=false;end.replaceChildren(el('span','','Загрузка…'));
    try{
      const access=feed.feed_access(activeOptions.is_newsfeed_available!==false,!!activeOptions.need_premium_for_newsfeed,!!app.me?.is_premium);
      if(access!==1)throw Error(access===2?'Для новостей нужен Telegram Premium.':'Telegram не включил новости для этого аккаунта.');
      const kind=feed.feed_request(p.recommended,!!p.query,!p.started,p.explicit,app.resume);
      const data=await readPage(p,kind); if(page!==p)return;
      const {added,total,moved}=appendPage(p,data);
      p.started=true;
      const state=feed.feed_next(kind,total,added,moved);
      p.done=state===0;p.paused=state===2;
      end.replaceChildren();
      if(!p.done)end.append(button('Загрузить ещё',()=>more(true)));
      else if(!p.cards.length)end.append(el('span','',p.query?'Ничего не найдено':p.recommended?'Нет рекомендаций':'Публикаций пока нет'));
      else if(!p.query)end.append(el('span','','Вы всё посмотрели'));
      if(!p.done&&!p.paused&&added)requestAnimationFrame(()=>{if(page===p&&bottom())more();});
    }catch(error){
      if(page!==p)return;
      p.paused=true;end.replaceChildren(el('span','',error.message),button('Повторить',()=>more(true)));
    }finally{p.busy=false;}
  }
  function reload(explicit=false,query=''){
    if(!authorized)return;
    const searchPool=page&&!page.recommended?(page.query?page.searchPool:page.cards.flatMap(c=>c.messages)):[];
    posts.clear(); stream.replaceChildren(); scrollTo(0,0);
    page={query,recommended:app.recommended,seen:new Set(),cursor:null,explicit,started:false,cards:[],searchPool:query?searchPool:[]};
    $('recommended').setAttribute('aria-pressed',String(app.recommended));$('added').setAttribute('aria-pressed',String(!app.recommended));
    return more();
  }
  function showSearch(open){
    $('search').hidden=!open;$('brand').hidden=open;$('find').replaceChildren(icon(open?'close':'search'));
    $('find').setAttribute('aria-label',open?'Закрыть поиск':'Поиск');
    if(open){input.placeholder=app.recommended?'Поиск в новостях':'В загруженных постах';input.focus();}
    else input.value='';
  }
  function switchTab(recommended){
    if(app.recommended===recommended){scrollTo(0,0);return;}
    showSearch(false);app.recommended=recommended;
    td('setNewsfeedRecommendedTabSelected',{is_selected:recommended}).catch(e=>toast(e.message));reload();
  }
  function onBack(){
    if(viewer.back())return true;
    if($('modal').open){ui.close();return true;}
    if(!$('search').hidden){showSearch(false);if(page?.query)reload();return true;}
    return false;
  }
  window.onBack=onBack;
  $('settings').replaceChildren(icon('menu'));$('settings').onclick=settingsUI.menu;
  $('refresh').replaceChildren(icon('refresh'));$('refresh').onclick=()=>reload(true,input.value.trim());
  $('layout').onclick=safe(toggleLayout);layout();showSearch(false);
  $('find').onclick=()=>{if($('search').hidden)showSearch(true);else onBack();};
  $('search').onsubmit=e=>{e.preventDefault();input.blur();reload(false,input.value.trim());};
  input.onsearch=()=>{if(!input.value&&page?.query)reload();};
  $('recommended').onclick=()=>switchTab(true);$('added').onclick=()=>switchTab(false);
  $('up').replaceChildren(icon('up'));$('up').onclick=()=>scrollTo(0,0);
  addEventListener('keydown',e=>{
    if(e.defaultPrevented)return;
    if(e.key==='Escape'&&onBack())e.preventDefault();
    if(e.ctrlKey&&e.key==='f'&&authorized&&!viewer.active){e.preventDefault();showSearch(true);}
  });
  addEventListener('scroll',()=>{$('up').hidden=scrollY<innerHeight*1.25;if(bottom())more();},{passive:true});
  window.ready=async()=>{
    const epoch=clientEpoch;
    $('news').hidden=false;end.replaceChildren(el('span','','Подключение…'));
    const [me]=await Promise.all([td('getMe').catch(()=>null),...['is_newsfeed_available','need_premium_for_newsfeed'].map(async name=>{
      const v=await td('getOption',{name}).catch(()=>null); if(epoch===clientEpoch && v?.['@type']==='optionValueBoolean')activeOptions[name]=v.value;
    })]);
    if(epoch!==clientEpoch)return;
    app.me=me;authorized=true;app.recommended=app.options.is_recommended_newsfeed_selected!==false;
    layout();reload();
  };
  if(!window.feed){$('login').textContent='Не удалось открыть модуль Blood. Обновите WebView.';return;}
  td('getAuthorizationState').then(authorization).catch(e=>{$('login').textContent=e.message;});
})();
