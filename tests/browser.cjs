// Run with playwright-core and installed Chrome after building the WASM bundle.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const routeMedia = require('./media-fixture.cjs');
async function run(browser, mobile) {
  const page=await browser.newPage({viewport:mobile?{width:360,height:740}:{width:1080,height:800},colorScheme:mobile?'light':'dark'});
  page.setDefaultTimeout(4500);
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('console',msg=>{ if(msg.type()==='error')errors.push(msg.text()); });
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.hostname==='media.bloodscroll.local')return routeMedia(route);
    if(url.hostname!=='app.bloodscroll.local')return route.abort();
    const file=path.resolve(__dirname,'../web',url.pathname.slice(1));
    if(!file.startsWith(path.resolve(__dirname,'../web')+path.sep)||!fs.existsSync(file))return route.fulfill({status:404});
    return route.fulfill({path:file,headers:{'Content-Security-Policy':"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://media.bloodscroll.local; media-src blob: https://media.bloodscroll.local; form-action 'none'; base-uri 'none'"}});
  });
  await page.addInitScript(mobile=>{
    window.sent=[];
    function send(json){
      const q=JSON.parse(json); sent.push(q);
      function message(i,content,album='0'){
        return {'@type':'message',id:i,chat_id:-1000000000-i%2,date:1798600000-i,media_album_id:album,
          content:{'@type':'messageText',text:{text:content,entities:[{offset:0,length:6,type:{'@type':'textEntityTypeBold'}}]}},
          interaction_info:{reply_info:{reply_count:3},view_count:3120,reactions:{reactions:[{type:{'@type':'reactionTypeEmoji',emoji:'👍'},total_count:42,is_chosen:false}]}}};
      }
      const data={
        getAuthorizationState:{'@type':'authorizationStateWaitTdlibParameters'},
        getLinkPreview:{title:'Небо',type:{'@type':'linkPreviewTypeTheme',documents:[{file_name:'sky.attheme',document:{id:99,size:27}}]}},
        readFilePart:{data:btoa('actionBarDefault=#ff0099ff\n')},
        getWebPageInstantView:{is_full:true,blocks:[{'@type':'pageBlockParagraph',text:{'@type':'richTextBold',text:{'@type':'richTextPlain',text:'Текст статьи'}}}]},
        getMe:{id:123,first_name:'Алексей'},
        getOption:{'@type':'optionValueBoolean',value:q.name==='is_newsfeed_available'},
        getRecommendedNewsfeed:{recommendation_id:'12345',items:!q.refresh&&sent.filter(v=>v['@type']==='getRecommendedNewsfeed').length>1?[]:[
          ...['Запуск новой обсерватории','Дайджест технологий','Снимки экспедиции','Погода на выходных','Походы по Алтаю','Прогулка по городу'].map((t,i)=>({message:message(i+1,t+'\n\nПроверка отображения новости в общей ленте. Здесь текст из тестового источника.'),recommendation_rank:i})),
          ...[11,13].map(i=>({message:{...message(i,'','424242'),content:{'@type':'messagePhoto',photo:{sizes:[{width:128,height:72,photo:{id:i,size:1067,local:{is_downloading_completed:true,path:`/tmp/photo-${i}.png`}}}]},caption:{text:`Альбом · ${i}`}}},recommendation_rank:i})),
          {message:{...message(7,'Видео'),content:{'@type':'messageVideo',video:{duration:75,width:1280,height:720,thumbnail:{file:{id:601,size:50,local:{is_downloading_completed:true,path:'/tmp/thumb.png'}}},video:{id:602,size:10485760,local:{is_downloading_completed:false}}},caption:{text:'Видео'}}},recommendation_rank:6},
          {message:{...message(8,'GIF'),content:{'@type':'messageAnimation',animation:{duration:3,width:480,height:480,thumbnail:{file:{id:603,size:50,local:{is_downloading_completed:true,path:'/tmp/gif-thumb.png'}}},animation:{id:604,size:1048576,local:{is_downloading_completed:false}}},caption:{text:'GIF'}}},recommendation_rank:7}
        ]},

        getChat:q.chat_id===777?{id:777,title:'Личный чат',type:{is_channel:false,supergroup_id:0}}:{title:q.chat_id%2?'Наука и космос':'Новости технологий',type:{is_channel:true,supergroup_id:41},photo:q.chat_id%2?{small:{id:501,size:100,local:{is_downloading_completed:false}}}:null},
        getChats:{chat_ids:[777]},searchChats:{chat_ids:[777]},
        forwardMessages:{messages:[{id:999,chat_id:777,content:{'@type':'messageText',text:{text:'x'}}}]},
        sendMessage:{id:1000,chat_id:777,content:{'@type':'messageText',text:{text:'x'}}},
        downloadFile:q.file_id===501?{id:501,size:100,local:{is_downloading_completed:true,path:'/tmp/avatar.png'}}:q.file_id===602?{id:602,size:10485760,local:{is_downloading_completed:true,path:'/tmp/video.mp4'}}:q.file_id===604?{id:604,size:1048576,local:{is_downloading_completed:true,path:'/tmp/animation.mp4'}}:{id:99,size:27,local:{is_downloading_completed:true}},
        getSupergroup:{status:{'@type':'chatMemberStatusLeft'}},toggleChatIsHiddenFromChatLists:{'@type':'chatJoinResultSuccess'},
        getNewsfeed:{messages:q.from_position?[message(34,'Второе сообщение')]:[message(30,'Первое сообщение','9223372036854775807'),message(32,'Подпись альбома','9223372036854775807'),message(34,'Второе сообщение')]},
        searchRecommendedNewsfeed:{items:[{message:message(1,'Итоги поиска')}]},
        getNewsfeedInterestCategories:{categories:[{title:'Путешествия',id:10}],selected_category_ids:[]},
        getMessageThread:{chat_id:-10001,message_thread_id:5,messages:[]},getMessageThreadHistory:{messages:[]},
        getMessageAvailableReactions:{popular_reactions:[{type:{'@type':'reactionTypeEmoji',emoji:'🔥'}}]},
        getNewsfeedHiddenChats:{chats:[]},createPrivateChat:{id:123}
      }[q['@type']] || {'@type':'ok'};
      setTimeout(()=>window.receiveTD(JSON.stringify({...data,'@extra':q['@extra']})),2);
    }
    if(mobile)window.Android={send};else {
      const events=new EventTarget();
      window.chrome.webview={postMessage:send,addEventListener:events.addEventListener.bind(events)};
      window.frameState=(maximized,fullscreen)=>events.dispatchEvent(new MessageEvent('message',{data:{'@type':'windowState',maximized,fullscreen}}));
    }
  },mobile);
  try {
    await page.goto('https://app.bloodscroll.local/index.html');
    await page.locator('#login [name=api_id]').waitFor();
    const shot=async label=>{if(process.env.PREVIEW_DIR)await page.screenshot({path:path.join(process.env.PREVIEW_DIR,`${mobile?'android':'windows'}-${label}.png`)});};
    await shot('login');
    await page.evaluate(()=>receiveTD({'@type':'updateAuthorizationState',authorization_state:{'@type':'authorizationStateWaitPhoneNumber'}}));
    await page.getByText('Войти по QR-коду').click();
    await page.evaluate(()=>receiveTD({'@type':'updateAuthorizationState',authorization_state:{'@type':'authorizationStateWaitOtherDeviceConfirmation',link:'tg://login?token=testing'}}));
    await page.locator('#login canvas, #login img, #login .auth-qr svg').first().waitFor();
    await page.waitForFunction(()=>window.QRCode && document.querySelector('#login canvas')?.height>150);
    await page.evaluate(()=>receiveTD({'@type':'updateAuthorizationState',authorization_state:{'@type':'authorizationStateReady'}}));
    await page.locator('article .name').first().getByText('Наука и космос').waitFor();
    assert.equal(await page.locator('article').count(),9);
    const click=label=>page.getByRole('button',{name:label,exact:true}).first().click();
    if(!mobile){
      assert.equal(await page.locator('#titlebar').evaluate(el=>el.offsetHeight),28);
      const edges=[[1,400,10],[1079,400,11],[540,1,12],[1,1,13],[1079,1,14],[540,799,15],[1,799,16],[1079,799,17]];
      for(const [x,y] of edges)await page.mouse.click(x,y);
      assert.deepEqual(await page.evaluate(()=>sent.filter(q=>q.action==='resize').map(q=>q.edge)),edges.map(row=>row[2]));
      await click('Развернуть окно');
      assert(await page.evaluate(()=>sent.some(q=>q['@type']==='windowCommand'&&q.action==='maximize')));
      await page.evaluate(()=>frameState(true,false));
      await page.mouse.click(1,400);
      assert.equal(await page.evaluate(()=>sent.filter(q=>q.action==='resize').length),8);
      await click('Восстановить окно');
      await page.evaluate(()=>frameState(false,false));
    }
    await shot('feed');
    await page.locator('article .avatar img').first().waitFor();
    assert(await page.locator('article .avatar img').count()>=1);
    assert(!await page.evaluate(()=>sent.some(q=>q['@type']==='getNewsfeedSponsoredMessages')));
    const overlay=page.locator('#viewer');
    const image=overlay.locator('.v-frame');
    await page.locator('.gallery>img').first().click();
    await overlay.getByText('Альбом · 11').waitFor();
    await page.waitForFunction(()=>document.querySelector('#viewer img.v-frame')?.naturalWidth===128);
    await click('Увеличить');
    await page.keyboard.press('+');
    assert.equal(await overlay.locator('.v-zoom').textContent(),'300%');
    await click('Повернуть (R)');
    assert.match(await image.getAttribute('style'),/rotate\(90deg\)/);
    await page.keyboard.press('ArrowRight');
    await overlay.getByText('Альбом · 13').waitFor();
    await page.waitForFunction(()=>document.querySelector('#viewer img.v-frame')?.naturalWidth===128);
    await page.keyboard.press('0');
    await page.keyboard.press('f');
    assert(await overlay.evaluate(node=>node.classList.contains('full')));
    if(!mobile)assert(await page.evaluate(()=>sent.some(q=>q.action==='fullscreen')));
    await page.keyboard.press('Escape');
    assert(await overlay.isVisible());
    await page.keyboard.press('r');
    await page.keyboard.press('r');
    await click('Предыдущее медиа');
    await overlay.getByText('Альбом · 11').waitFor();
    await page.waitForFunction(()=>document.querySelector('#viewer img.v-frame')?.naturalWidth===128);
    await image.hover();
    for(let i=0;i<5;i++)await page.mouse.wheel(0,-120);
    await page.waitForFunction(()=>document.querySelector('#viewer .v-zoom').innerText==='600%');
    await shot('photo');
    await page.keyboard.press('0');
    assert.equal(await overlay.locator('.v-zoom').textContent(),'100%');
    if(mobile){
      await page.mouse.move(260,380); await page.mouse.down();
      await page.mouse.move(90,380,{steps:8});await page.mouse.up();
      await overlay.getByText('Альбом · 13').waitFor();
    }
    await page.keyboard.press('Escape');
    assert(!await overlay.isVisible());
    await page.locator('.media-player.video .media-play').first().click();
    await page.locator('.media-player.video video').first().waitFor();
    await page.locator('.media-player.gif').scrollIntoViewIfNeeded();
    await page.locator('.media-player.gif video').first().waitFor();
    await page.waitForFunction(()=>sent.some(q=>q['@type']==='downloadFile'&&q.file_id===602));
    assert(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth));
    await page.waitForFunction(()=>document.querySelector('.media-player.video video')?.readyState>=2 && document.querySelector('.media-player.gif video')?.currentTime>0);
    await page.locator('.media-player.video video').evaluate(v=>{v.pause();v.currentTime=1.25;});
    await page.locator('.media-player.video .media-expand').click();
    const movie=overlay.locator('video');
    await page.waitForFunction(()=>{const v=document.querySelector('#viewer video');return v?.duration===4 && !v.paused && v.currentTime>1.3;});
    assert(await page.locator('.media-player.video video').evaluate(v=>v.paused));
    await page.keyboard.press('Space');
    assert(await movie.evaluate(v=>v.paused));
    await page.keyboard.press('f');await page.keyboard.press('5');
    await page.waitForFunction(()=>{const v=document.querySelector('#viewer video');return !v.seeking && Math.abs(v.currentTime-2)<.05;});
    await page.keyboard.press('Escape');
    await page.keyboard.press('m');assert(await movie.evaluate(v=>v.muted));await page.keyboard.press('m');
    await overlay.locator('.v-seek').evaluate(range=>{range.value=2.5;range.dispatchEvent(new Event('input'));});
    await page.waitForFunction(()=>{const v=document.querySelector('#viewer video');return !v.seeking && Math.abs(v.currentTime-2.5)<.05;});
    await overlay.locator('.v-rate').selectOption('1.5');
    assert.equal(await movie.evaluate(v=>v.playbackRate),1.5);
    await shot('video');
    await click('Следующее медиа');
    await page.waitForFunction(()=>{const v=document.querySelector('#viewer video');return v?.loop && v.muted && v.currentTime>0;});
    assert(await page.evaluate(()=>onBack()));
    assert(!await overlay.isVisible());
    assert.equal(await page.locator('.media-player.video video').evaluate(v=>v.currentTime),2.5);
    assert.equal(await page.locator('#viewer video').count(),0);
    await page.evaluate(()=>receiveTD({'@type':'updateMessageContent',message_id:1,chat_id:-1000000001,new_content:{'@type':'messageText',text:{text:'Статья',entities:[]},link_preview:{instant_view_version:1,site_name:'Новости',url:'https://example.org/'}}}));
    await click('Быстрый просмотр'); await page.locator('.article strong').getByText('Текст статьи').waitFor(); await click('Закрыть');
    await click('В Избранное'); await page.waitForFunction(()=>sent.some(q=>q['@type']==='forwardMessages'&&q.chat_id===123));
    await page.locator('article').first().click({button:'right'});
    await page.locator('#modal').getByRole('button',{name:'Копировать текст',exact:true}).waitFor();await click('Закрыть');
    await click('Переслать');await page.locator('#modal').getByRole('button',{name:/Личный чат/}).click();
    await page.locator('#modal textarea').fill('Комментарий к пересылке');await page.locator('#modal').getByRole('button',{name:'Переслать',exact:true}).click();
    await page.waitForFunction(()=>sent.some(q=>q['@type']==='sendMessage'&&q.reply_to?.message_id===999&&q.chat_id===777));
    await click('Реакции'); await page.getByText('🔥',{exact:true}).click();
    await page.waitForFunction(()=>sent.some(q=>q['@type']==='addMessageReaction'));
    await click('Комментарии');await page.locator('textarea').fill('черновик');await click('Закрыть');
    await click('Действия');await click('Управление подпиской');await click('Добавить только в новости');await click('Подтвердить');
    await page.waitForFunction(()=>sent.some(q=>q['@type']==='toggleChatIsHiddenFromChatLists'&&q.is_hidden_from_chat_lists));
    assert(!await page.evaluate(()=>sent.some(q=>q['@type']==='sendMessage'&&q.chat_id===-10001)));
    await click('Добавленные');await page.getByText('Вы всё посмотрели').waitFor();
    assert.equal(await page.locator('article').count(),2);
    assert.equal(await page.locator('article').first().locator('.formatted').count(),2);
    await click('Поиск');const input=page.locator('#search input');await input.fill('второе');await input.press('Enter');
    await page.waitForFunction(()=>document.querySelectorAll('article').length===1);
    await click('Закрыть поиск'); await click('Для вас');await click('Обновить');
    await page.waitForFunction(()=>sent.some(q=>q['@type']==='getRecommendedNewsfeed'&&q.refresh));
    await click('Настройки');await click('Оформление');await click('Ночная');await click('Закрыть');
    assert.equal(await page.evaluate(()=>themes.mode()),'dark');
    await click('Настройки');await click('Оформление');await click('Тема по ссылке');
    await page.locator('input[type=url]').fill('https://t.me/addtheme/sky');await click('Получить тему');await click('sky.attheme');
    await page.waitForFunction(()=>themes.mode()==='custom');
    assert.equal(await page.evaluate(()=>document.documentElement.style.getPropertyValue('--header')),'#0099ff');await click('Закрыть');
    await click('Настройки');await click('Интересы');await click('Путешествия');await click('Сохранить');
    await page.waitForFunction(()=>sent.some(q=>q['@type']==='setNewsfeedInterestCategories'&&q.category_ids[0]===10));
    await page.evaluate(()=>receiveTD({'@type':'updateAuthorizationState',authorization_state:{'@type':'authorizationStateClosed'}}));
    assert.equal(await page.locator('article').count(),0);
    assert.deepEqual(errors,[]);
    console.log(mobile?'Android':'Windows','bridge fixture OK');
  }catch(e){
    console.error(errors,await page.locator('video').evaluateAll(nodes=>nodes.map(v=>({ready:v.readyState,paused:v.paused,time:v.currentTime,code:v.error?.code}))));
    if(process.env.PREVIEW_DIR)await page.screenshot({path:path.join(process.env.PREVIEW_DIR,'viewer-failure.png')});
    throw e;
  }
  finally{await page.close();}
}
(async()=>{const browser=await chromium.launch({channel:'chrome',headless:true});try{await run(browser,true);await run(browser,false);}finally{await browser.close();}})().catch(err=>{console.error(err);process.exitCode=1;});
