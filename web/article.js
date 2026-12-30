'use strict';
(() => {
  const {el,link,button}=ui;
  const styles={Bold:'strong',Italic:'em',Underline:'u',Strikethrough:'s',Subscript:'sub',Superscript:'sup',Fixed:'code',Marked:'mark'};
  function inline(item,depth=0){
    if(depth>32||!item)return document.createTextNode('');
    if(typeof item==='string')return document.createTextNode(item);
    const kind=item['@type']?.slice(8);
    const url=item.url || (item.username && 'https://t.me/'+item.username);
    const node=url?link(url,''):el(styles[kind]||'span');
    if(kind==='Spoiler'){node.className='spoiler';node.onclick=()=>node.className='';}
    if(item.texts)for(const part of item.texts)node.append(inline(part,depth+1));
    else node.append(inline(item.text||item.alternative_text||item.expression||item.button?.text,depth+1));
    return node;
  }
  const tags={Title:'h2',Subtitle:'h3',Header:'h3',Subheader:'h4',SectionHeading:'h4',Preformatted:'pre',BlockQuote:'blockquote',PullQuote:'blockquote',ExpandableBlockQuote:'details',Details:'details',Footer:'small',Divider:'hr',Paragraph:'p'};
  function render(article,media,original){
    const root=el('div','article'); root.dir=article.is_rtl?'rtl':'auto';
    let incomplete=!article.is_full;
    function append(parent,blocks,depth){
      if(depth>24){incomplete=true;return;}
      for(const b of blocks){
        const kind=b['@type'].slice(9);
        const node=el(tags[kind]||'div');parent.append(node);
        if(kind==='Divider')continue;
        if(b.cover){append(node,[b.cover],depth+1);continue;}
        if(b.items){
          for(const row of b.items){
            const item=el('div','article-item'), inner=el('div');item.append(el('span','',row.label||'•'),inner);append(inner,row.blocks,depth+1);node.append(item);
          }continue;
        }
        if(b.cells){
          const table=el('table');node.className='article-table';node.append(inline(b.caption),table);
          for(const row of b.cells){const tr=el('tr');table.append(tr);for(const cell of row){const td=el(cell.is_header?'th':'td');td.append(inline(cell.text));td.colSpan=cell.colspan||1;td.rowSpan=cell.rowspan||1;tr.append(td);}}
          continue;
        }
        const text=b.text||b.header||b.subheader||b.title||b.subtitle||b.author||b.footer||b.kicker||b.expression;
        if(node.tagName==='DETAILS'){
          const summary=el('summary');summary.append(inline(text||'Показать цитату'));node.append(summary);node.open=!!b.is_open;
        }else if(text)node.append(inline(text));
        if(b.blocks)append(node,b.blocks,depth+1);
        if(b.photo?.sizes||b.animation||b.audio||b.video||b.voice_note||b.document){
          const gallery=el('div','gallery');node.append(gallery);media(b,gallery);
        }
        if(b.caption)node.append(inline(b.caption.text),inline(b.caption.credit));
        if(b.credit)node.append(inline(b.credit));
        // Never inject article HTML or load third-party frames in the privileged view.
        if(b.url)node.append(link(b.url,'Открыть источник'));
        for(const a of b.articles||[])node.append(link(a.url,a.title));
        if(!node.hasChildNodes()&&kind!=='Anchor')incomplete=true;
      }
    }
    append(root,article.blocks,0);
    if(incomplete&&original)root.append(button('Полная версия в Telegram',original,'row active'));
    return root;
  }
  window.articleView=render;
})();
