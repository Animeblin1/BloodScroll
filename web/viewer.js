'use strict';
(() => {
  const {el,action,button,icon}=ui;
  const core=window.feed;
  const sources=new WeakMap();
  const dialog=el('dialog');
  dialog.id='viewer';
  dialog.setAttribute('aria-label','Просмотр медиа');
  document.body.append(dialog);

  const stage=el('div','v-stage');
  const status=el('div','v-status');
  status.setAttribute('role','status');
  const top=el('div','v-top v-chrome'), bottom=el('div','v-bottom v-chrome');
  const details=el('div','v-details'), title=el('strong'), info=el('small');
  const headAvatar=ui.avatar('BloodScroll',0,36); headAvatar.classList.add('v-avatar');
  const caption=el('div','v-caption'), strip=el('div','v-strip');
  const forward=action('share','Переслать публикацию',()=>{
    const messages=item.card.messages;
    close();return discussion.forward(messages);
  },'v-forward');
  const previous=action('prev','Предыдущее медиа',()=>step(-1),'v-direction v-prev v-chrome');
  const next=action('next','Следующее медиа',()=>step(1),'v-direction v-next v-chrome');
  const zoomOut=action('zoomOut','Уменьшить',()=>zoom(-1));
  const zoomIn=action('zoomIn','Увеличить',()=>zoom(1));
  const scaleLabel=button('100%',()=>zoom(0),'v-zoom');
  scaleLabel.title='Вписать в окно (0)';
  const rotate=action('rotate','Повернуть (R)',()=>turn(1));
  const full=action('expand','На весь экран (F)',()=>setFull(!fullscreen));
  const dismiss=action('close','Закрыть просмотрщик',close,'v-close');
  details.append(title,info);
  top.append(headAvatar,details,forward,zoomOut,scaleLabel,zoomIn,rotate,full,dismiss);
  const transport=el('div','v-transport');
  const play=action('play','Воспроизвести',togglePlayback,'v-play');
  const seek=slider('Позиция видео','v-seek',0.01);
  const clock=el('time');
  const mute=action('volume','Выключить звук',toggleMute);
  const volume=slider('Громкость','v-volume',0.01);
  const rate=el('select','v-rate');
  rate.setAttribute('aria-label','Скорость воспроизведения');
  for(const speed of [0.5,0.75,1,1.25,1.5,1.75,2])rate.append(new Option(speed+'×',speed,false,speed===1));
  transport.append(play,seek,clock,mute,volume,rate);
  bottom.append(caption,strip,transport);
  dialog.append(stage,status,top,bottom,previous,next);

  let session=null, item=null, frame=null, video=null, generation=0, fullscreen=false;
  let width=0, height=0, fit=1, scale=1, turns=0, x=0, y=0;
  let lastInput=0, idleTimer, tapTimer, gesture=null, previousTap=null;
  const pointers=new Map();
  function slider(label,cls,step){
    const input=el('input',cls); input.type='range';input.min=0;input.max=1;input.step=step;
    input.setAttribute('aria-label',label);return input;
  }
  function setSlider(input,value,max){
    input.max=max; input.value=value;
    input.style.setProperty('--played',(max>0?value*100/max:0)+'%');
  }
  function control(node,name,label){
    if(node.title===label)return;
    node.replaceChildren(icon(name));node.title=label;node.setAttribute('aria-label',label);
  }
  function clockTime(seconds){
    const n=Math.floor(Number.isFinite(seconds)?seconds:0);
    const hours=Math.floor(n/3600), minutes=Math.floor(n/60)%60;
    return (hours?hours+':'+String(minutes).padStart(2,'0'):minutes)+':'+String(n%60).padStart(2,'0');
  }
  function renderTime(){
    if(!video)return;
    const duration=Number.isFinite(video.duration)?video.duration:0;
    clock.textContent=clockTime(video.currentTime)+' / '+clockTime(duration);
    seek.disabled=!duration;
    if(!seek.matches(':active'))setSlider(seek,video.currentTime,duration||1);
  }
  function renderSound(){
    if(!video)return;
    const silent=video.muted||!video.volume;
    control(mute,silent?'muted':'volume',silent?'Включить звук':'Выключить звук');
    setSlider(volume,video.muted?0:video.volume,1);
  }
  function renderPlayback(){
    if(!video)return;
    control(play,video.paused?'play':'pause',video.paused?'Воспроизвести':'Пауза');
    wake();
  }
  function togglePlayback(){
    if(!video)return;
    if(video.paused)video.play().catch(()=>{});else video.pause();
  }
  function toggleMute(){
    if(!video)return;
    if(!video.volume){video.volume=0.5;video.muted=false;}else video.muted=!video.muted;
  }
  function changeVolume(value,delta){
    if(!video)return;
    video.volume=core.viewer_volume(value,delta);video.muted=!video.volume;
  }
  function seekTo(position,delta){
    if(!video||!Number.isFinite(video.duration))return;
    video.currentTime=core.viewer_seek(position,video.duration,delta);renderTime();
  }
  seek.oninput=()=>{seekTo(seek.valueAsNumber,0);setSlider(seek,seek.valueAsNumber,Number(seek.max));};
  volume.oninput=()=>changeVolume(volume.valueAsNumber,0);
  rate.onchange=()=>{if(video)video.playbackRate=Number(rate.value);};

  function wake(){
    if(!session)return;
    clearTimeout(idleTimer); dialog.classList.remove('idle');lastInput=performance.now();
    if(!video||video.paused)return;
    const hide=()=>{
      const engaged=pointers.size>0||!!dialog.querySelector('.v-transport:hover, input:focus-visible, select:focus-visible, .v-caption:hover, .v-strip:hover');
      if(core.viewer_hide_controls(performance.now()-lastInput,!!video&&!video.paused,engaged))dialog.classList.add('idle');
      else if(video&&!video.paused)idleTimer=setTimeout(hide,500);
    };
    idleTimer=setTimeout(hide,2550);
  }
  function windowState(on){
    if(fullscreen===!!on)return;
    fullscreen=!!on;
    dialog.classList.toggle('full',fullscreen);
    control(full,fullscreen?'contract':'expand',fullscreen?'Выйти из полноэкранного режима (F)':'На весь экран (F)');
    requestAnimationFrame(layout);
  }
  function setFull(on){
    if(on===fullscreen)return;
    // Android already runs edge-to-edge. WebView2 also changes the native window.
    if(window.windowCommand)window.windowCommand(on?'fullscreen':'exitFullscreen');
    windowState(on);
  }
  function project(newScale,anchorX=0,anchorY=0,dx=0,dy=0){
    if(!frame||!width||!height)return;
    const sideways=turns%2;
    x=core.viewer_pan(x,anchorX,dx,scale,newScale,sideways?height:width,stage.clientWidth);
    y=core.viewer_pan(y,anchorY,dy,scale,newScale,sideways?width:height,stage.clientHeight);
    scale=newScale;
    frame.style.width=width+'px';frame.style.height=height+'px';
    frame.style.transform=`translate(-50%, -50%) translate(${x}px, ${y}px) rotate(${turns*90}deg) scale(${scale})`;
    scaleLabel.textContent=Math.round(scale*100)+'%';
    zoomIn.disabled=scale>=Math.max(8,fit);
    zoomOut.disabled=scale<=Math.min(0.125,fit);
    stage.classList.toggle('pan',scale>fit+0.0001);
  }
  function layout(){
    if(!session||!frame||!width||!height)return;
    const fitted=Math.abs(scale-fit)<0.00001;
    // Controls overlay the media; resizing never changes an explicit user zoom.
    fit=core.viewer_fit(width,height,stage.clientWidth,stage.clientHeight,turns,Number(!!video||fullscreen));
    if(fitted)x=y=0;
    project(fitted?fit:scale);
  }
  function fitFrame(){x=y=0;scale=fit;layout();}
  function zoom(direction,cx=0,cy=0){
    if(!direction){fitFrame();return;}
    project(core.viewer_zoom(scale,fit,direction),cx,cy);
  }
  function turn(direction){turns=core.viewer_turn(turns,direction);fitFrame();}
  new ResizeObserver(layout).observe(stage);
  function naturalSize(){
    width=video?video.videoWidth:frame.naturalWidth;
    height=video?video.videoHeight:frame.naturalHeight;
    fitFrame();
  }
  function notice(text,failed=false){
    status.hidden=!text;status.replaceChildren(text);
    if(failed)status.append(button('Повторить',()=>select(session.index)));
  }
  function release(){
    generation++;clearTimeout(tapTimer);clearTimeout(idleTimer);
    pointers.clear();gesture=previousTap=null;
    if(video){
      const inline=item.node.querySelector('video');
      if(inline && video.readyState>=1){
        inline.currentTime=video.currentTime;inline.volume=video.volume;inline.muted=video.muted;
        inline.playbackRate=video.playbackRate;
      }
      video.pause();video.removeAttribute('src');video.load();
    }
    frame=video=null;stage.replaceChildren();width=height=turns=x=y=0;fit=scale=1;
    stage.classList.remove('pan');
  }
  function updateStrip(){
    const {index,items}=session;
    strip.replaceChildren();strip.hidden=items.length<2;
    if(strip.hidden)return;
    const count=Math.min(items.length,innerWidth<500?5:9);
    const start=Math.max(0,Math.min(index-Math.floor(count/2),items.length-count));
    for(let i=start;i<start+count;i++){
      const thumb=button('',()=>{if(i!==session.index)select(i);});
      thumb.setAttribute('aria-label',`Открыть медиа ${i+1}`);thumb.setAttribute('aria-current',String(i===index));
      const url=items[i].preview();
      if(url){const img=el('img');img.alt='';img.src=url;thumb.append(img);}
      else if(items[i].kind==='photo')thumb.textContent=i+1;
      else thumb.append(icon('play'));
      strip.append(thumb);
    }
  }
  addEventListener('resize',()=>{if(session)updateStrip();},{passive:true});
  function select(index){
    release();
    session.index=index;item=session.items[index];
    const version=generation, photo=item.kind==='photo';
    const fresh=()=>session && generation===version;
    const inline=item.node.querySelector('video');
    const when=item.card.node.querySelector('.byline small')?.textContent;
    const channelName=item.card.node.querySelector('.name')?.textContent||'BloodScroll';
    title.textContent=channelName;
    const chatId=item.card.messages[0]?.chat_id;
    headAvatar.replaceChildren(ui.el('span','avatar-initials',ui.initials(channelName)));
    headAvatar.style.backgroundColor=`hsl(${ui.hue(chatId)},54%,55%)`;
    ui.chat(chatId).then(c=>{if(session&&item.card.messages[0]?.chat_id===chatId)ui.fillAvatar(headAvatar,c.photo);}).catch(()=>{});
    info.textContent=[`${index+1} из ${session.items.length}`,when].filter(Boolean).join(' · ');
    previous.hidden=!index;next.hidden=index===session.items.length-1;
    forward.hidden=!!item.card.messages.some(m=>m.has_protected_content);
    caption.textContent=item.caption||'';caption.hidden=!caption.textContent;caption.scrollTop=0;
    transport.hidden=photo;turns=0;scaleLabel.textContent='—';zoomIn.disabled=zoomOut.disabled=rotate.disabled=true;
    updateStrip();wake();notice('Загрузка…');item.opened();
    const preview=item.preview();
    const failed=()=>{if(fresh())notice(photo?'Не удалось открыть фото. ':'Видео не воспроизводится. ',true);};
    frame=el(photo?'img':'video','v-frame');frame.draggable=false;
    if(photo){
      frame.alt='Фото';
      frame.onload=()=>{if(fresh()){naturalSize();notice('');rotate.disabled=false;}};
      frame.onerror=failed;
      if(preview)frame.src=preview;
    }else{
      video=frame;video.playsInline=true;video.preload='auto';
      if(preview)video.poster=preview;
      video.loop=item.kind==='gif';video.muted=inline?.muted??video.loop;
      video.volume=inline?.volume??1;rate.value=String(inline?.playbackRate||1);
      if(rate.selectedIndex<0)rate.value='1';
      renderPlayback();renderSound();renderTime();
      video.onloadedmetadata=()=>{
        if(!fresh())return;
        naturalSize();rotate.disabled=false;notice('');
        if(inline?.currentTime&&!inline.ended)seekTo(inline.currentTime,0);
        video.playbackRate=Number(rate.value);renderTime();
      };
      video.onerror=failed;
      video.onwaiting=()=>{if(fresh()&&!video.paused)notice('Загрузка…');};
      video.onplaying=video.oncanplay=()=>{if(fresh())notice('');};
      video.ontimeupdate=()=>{if(fresh())renderTime();};
      video.onpause=video.onplay=()=>{if(fresh())renderPlayback();};
      video.onvolumechange=()=>{if(fresh())renderSound();};
    }
    stage.append(frame);
    const load=inline?.currentSrc?Promise.resolve(inline.currentSrc):item.load(p=>{
      if(fresh()&&!width&&p!==null)notice(`Загрузка ${p}%`);
    });
    load.then(url=>{
      if(!fresh())return;
      if(frame.src!==url)frame.src=url;
      if(video)video.play().catch(()=>{if(fresh())renderPlayback();});
    }).catch(()=>{if(fresh()&&!width)failed();});
  }
  function step(direction){
    const index=core.viewer_index(session.index,direction,session.items.length);
    if(index>=0&&index!==session.index)select(index);
  }
  function open(node){
    if(!node.isConnected||session)return;
    // Snapshot only visible-to-the-user attachments; never reveal an unopened spoiler.
    const scope=node.closest('dialog, #stream')||node.parentElement;
    const items=[...scope.querySelectorAll('[data-viewable]')].map(n=>sources.get(n)).filter(Boolean);
    const index=items.indexOf(sources.get(node));if(index<0)return;
    session={items,index};
    for(const media of document.querySelectorAll('video,audio'))media.pause();
    dialog.showModal();dialog.focus({preventScroll:true});select(index);
  }
  function close(){
    if(!session)return;
    setFull(false);release();session=item=null;dialog.close();strip.replaceChildren();
    title.textContent=info.textContent=caption.textContent='';notice('');
    for(const gif of document.querySelectorAll('.media-player.gif video')){
      const rect=gif.getBoundingClientRect();
      if(rect.top<innerHeight&&rect.bottom>0&&gif.muted)gif.play().catch(()=>{});
    }
  }
  function back(){if(!session)return false;if(fullscreen)setFull(false);else close();return true;}
  dialog.oncancel=e=>{e.preventDefault();back();};
  // Changing slides can remove the focused thumbnail or hide a navigation arrow.
  // In that case Chromium dispatches the next key to body, not the dialog.
  window.addEventListener('keydown',e=>{
    if(!session)return;
    if((e.altKey||e.ctrlKey)&&e.key==='Enter'){e.preventDefault();setFull(!fullscreen);return;}
    if(e.altKey||e.metaKey)return;
    wake();
    if(e.key==='Escape'){e.preventDefault();back();return;}
    if(e.target.matches('input,select,textarea,[contenteditable]')||e.key==='Enter'&&e.target.matches('button'))return;
    if(e.key===' '&&!video&&e.target.matches('button'))return;
    if(video&&fullscreen&&!e.ctrlKey&&/^[0-9]$/.test(e.key)){
      seekTo(video.duration*Number(e.key)/10,0);e.preventDefault();return;
    }
    switch(e.key){
      case 'ArrowLeft':case 'ArrowRight':{
        const direction=e.key==='ArrowRight'?1:-1;
        if(video&&!e.ctrlKey)seekTo(video.currentTime,direction*5);else step(direction);
        break;
      }
      case 'PageDown':step(1);break;
      case 'PageUp':step(-1);break;
      case 'ArrowUp':case 'ArrowDown':if(video)changeVolume(video.volume,e.key==='ArrowUp'?0.05:-0.05);break;
      case '+':case '=':zoom(1);break;
      case '-':zoom(-1);break;
      case '0':zoom(0);break;
      case ' ':if(!e.repeat)togglePlayback();break;
      default:
        if(e.ctrlKey)return;
        if(e.code==='KeyF')setFull(!fullscreen);
        else if(e.code==='KeyR')turn(e.shiftKey?-1:1);
        else if(video&&e.code==='KeyK')togglePlayback();
        else if(video&&e.code==='KeyJ')seekTo(video.currentTime,-10);
        else if(video&&e.code==='KeyL')seekTo(video.currentTime,10);
        else if(e.code==='KeyM')toggleMute();
        else return;
    }
    e.preventDefault();
  },true);
  dialog.addEventListener('pointermove',e=>{if(e.pointerType!=='touch')wake();});
  dialog.addEventListener('pointerdown',e=>{if(e.pointerType!=='touch'||!stage.contains(e.target))wake();});
  dialog.addEventListener('focusin',wake);
  stage.onwheel=e=>{
    e.preventDefault();wake();
    if(e.deltaY)zoom(e.deltaY>0?-1:1,e.clientX-stage.clientWidth/2,e.clientY-stage.clientHeight/2);
  };
  function point(){
    const [a,b]=pointers.values();
    return b?{x:(a.clientX+b.clientX)/2,y:(a.clientY+b.clientY)/2,span:Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)}:
      {x:a.clientX,y:a.clientY,span:0};
  }
  stage.onpointerdown=e=>{
    if(e.button!==0||pointers.size>=2)return;
    stage.setPointerCapture(e.pointerId);pointers.set(e.pointerId,e);
    const start=point();gesture={start,last:start,pinched:pointers.size===2,moved:false};
  };
  stage.onpointermove=e=>{
    if(!pointers.has(e.pointerId))return;
    pointers.set(e.pointerId,e);
    const here=point(),{last,start}=gesture;
    if(Math.hypot(here.x-start.x,here.y-start.y)>5)gesture.moved=true;
    const newScale=here.span?core.viewer_pinch(scale,fit,last.span,here.span):scale;
    project(newScale,last.x-stage.clientWidth/2,last.y-stage.clientHeight/2,here.x-last.x,here.y-last.y);
    gesture.last=here;
  };
  stage.onpointercancel=()=>{pointers.clear();gesture=null;};
  stage.onpointerup=e=>{
    if(!pointers.delete(e.pointerId))return;
    const {start,moved,pinched}=gesture;
    if(pointers.size){gesture.last=point();return;}
    gesture=null;
    if(pinched)return;
    if(moved){
      const swipe=core.viewer_swipe(e.clientX-start.x,e.clientY-start.y,stage.clientWidth,scale>fit+0.0001);
      if(swipe===2)close();else if(swipe)step(swipe);
      return;
    }
    const double=previousTap&&e.timeStamp-previousTap.timeStamp<310&&Math.hypot(e.clientX-previousTap.clientX,e.clientY-previousTap.clientY)<30;
    if(double){
      previousTap=null;clearTimeout(tapTimer);
      if(video)setFull(!fullscreen);
      else if(scale!==fit)fitFrame();
      else project(fit<1?1:2,e.clientX-stage.clientWidth/2,e.clientY-stage.clientHeight/2);
    }else{
      previousTap=e;
      if(video)tapTimer=setTimeout(togglePlayback,310);
      else if(e.pointerType==='touch')dialog.classList.toggle('idle');
      else if(!stage.classList.contains('pan') && document.elementFromPoint(e.clientX,e.clientY)===stage)close();
    }
  };
  window.viewer={
    get active(){return !!session;},back,close,windowState,
    register(node,entry){node.dataset.viewable='';sources.set(node,{...entry,node});return ()=>open(node);},
    invalidate(card){if(session?.items.some(entry=>entry.card===card))close();}
  };
})();
