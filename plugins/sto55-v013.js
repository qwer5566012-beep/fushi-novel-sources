var fetchApi=require('@libs/fetch').fetchApi;
var load=require('cheerio').load;
var c={"id":"sto55","name":"思兔閱讀 STO55 v0.1.3","site":"https://sto55.com","book":"^/book/\\d+/?$","chapter":"^/book/\\d+/[^/]+","search":"/search","body":".readcotent,#content,.read-content,.chapter-content,.txtnav","title":"h1","list":".chapterlist,.chapter-list,#list,.listmain"};
function abs(p, base){ return new URL(p, base || c.site+'/').href; }
function rel(p, base){ return new URL(abs(p,base)).pathname; }

// Keep the WebView, verification and image requests on the same UA.
var ua=typeof navigator!=='undefined' && navigator.userAgent;
async function page(p, referer, form, ajax, diagnose){
  var url = abs(p);
  if(new URL(url).origin !== c.site) throw Error('目錄網域不符');
  var headers = {
    Accept: ajax ? 'text/html, */*;q=0.8' : 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language':'zh-TW,zh;q=0.9,en;q=0.7',
    'Sec-Fetch-Mode':ajax ? 'cors' : 'navigate'
  };
  if(ua) headers['User-Agent']=ua;
  if(referer) headers.Referer = referer;
  if(ajax) headers['X-Requested-With']='XMLHttpRequest';
  var init = {headers:headers};
  if(form){
    headers['Content-Type']='application/x-www-form-urlencoded';
    headers.Origin=c.site;
    init.method='POST';
    init.body=form;
  }
  var r=await fetchApi(url,init);
  if(diagnose){
    // Only return fixed labels. Never expose headers, cookies or response text.
    var head=(await r.text()).slice(0,65536);
    var cf=/cloudflare/i.test(r.headers.get('server')||'');
    var challenge=(r.headers.get('cf-mitigated')||'').toLowerCase()==='challenge' ||
      (cf && [403,503].includes(r.status) && /challenge-platform|cf_chl_opt|<title>Just a moment/.test(head));
    var label=challenge?'驗證頁':cf?'CF 無驗證標記':'無驗證標記';
    if(r.ok && !challenge) label=books(load(head)).length?'已找到書籍':'前段無書籍';
    return [{name:'診斷 '+r.status+' '+label,path:p}];
  }
  if(!r.ok) throw Error('HTTP '+r.status+' | '+rel(p));
  return load(await r.text());
}
function books($){
  var out=[], seen={}, pattern=new RegExp(c.book);
  $('a[href]').each(function(i,e){
    var a=$(e), url;
    try { url=new URL(a.attr('href'),c.site); } catch (_) { return; }
    var p=url.pathname;
    if(url.origin!==c.site || !pattern.test(p) || seen[p]) return;
    var img=a.find('img').first(), cover=img.attr('data-src')||img.attr('src');
    var n=a.attr('title')||a.find('.title,.novel-title,h3').first().text().trim()||a.text().trim()||img.attr('alt');
    if(!n) return;
    seen[p]=true;
    out.push({name:n,path:p,cover:cover?abs(cover):undefined});
  });
  return out;
}
exports.default={id:c.id,name:c.name,site:c.site,version:'0.1.3',icon:'',
imageRequestInit:{headers:ua?{'User-Agent':ua}:{}},
popularNovels:function(n,options){
  if(n>1) return Promise.resolve([]);
  return page(options && options.showLatestNovels ? '/' : '/top/allvisit_1.html').then(books);
},
searchNovels:function(q,n){
  if(n>1) return Promise.resolve([]);
  if(q.trim()==='診斷') return page('/top/allvisit_1.html',null,null,false,true);
  return page(c.search,c.site+'/', 'searchtype=all&searchkey='+encodeURIComponent(q)).then(books);
},
parseNovel:async function(p){
  var nine=c.id==='sto9', id=rel(p).split('/')[2].split('.')[0];
  var base=abs('/book/'+id+'/'), detail=nine?abs(p):base;
  var $=await page(detail,c.site+'/');
  var index=nine?base+'index.html':detail;
  var d=nine?await page(index,detail):$;
  var more=d('a[href*="/ajax_novels/chapterlist/"],a[href*="ajax_index.html"],a#loadmore').first();
  var expected=Number((more.text().match(/\d+/)||[])[0]);
  var prefix=(nine?'/txt/':'/book/')+id+'/';
  function collect(doc){
    var chapters=[], seen={}, root=doc('#allchapter');
    (root.length?root.find('a[href]'):doc('a[href]')).each(function(i,e){
      var a=doc(e), url=new URL(a.attr('href'),base), path=url.pathname, name=a.text().trim();
      if(url.origin!==c.site || !path.startsWith(prefix) || !/^\d+\.html$/.test(path.slice(prefix.length)) || !name || seen[path])return;
      seen[path]=true;
      chapters.push({name:name,path:path,chapterNumber:chapters.length+1});
    });
    return chapters;
  }
  var chapters=collect(d);
  if(more.attr('href')){
    var full=collect(await page(abs(more.attr('href'),index),index,null,true));
    // Some responses append only the missing chapters.
    if(expected && full.length+chapters.length===expected && !full.some(x=>chapters.some(y=>x.path===y.path))){
      full=chapters.concat(full);
      full.forEach((x,i)=>x.chapterNumber=i+1);
    }
    chapters=full;
  }
  if(!chapters.length || chapters.length<expected) throw Error('章節目錄不完整 '+chapters.length+'/'+(expected||'?'));
  var cover=$('meta[property="og:image"]').attr('content')||$('.novel-detail img,.bookinfo img,.book-img img').first().attr('src');
  return {path:p,name:$('h1').first().text().trim()||$('meta[property="og:title"]').attr('content')||$('title').text(),
    author:$('.author,.book-author').first().text().trim(),summary:$('.description,.intro,.novel-description').first().text().trim(),
    cover:cover?abs(cover):undefined,chapters:chapters};
},
parseChapter:function(p){return page(p, c.site+"/book/"+rel(p).split("/")[2]+(c.id==="sto9"?".html":"/")).then(function($){var el=$(c.body).first();el.find('script,style,iframe,ins,.ADVERTISEMENT').remove();if(!el.text().trim())throw Error('未解析到正文');return el.html();});},resolveUrl:abs};