'use strict';

window.onerror = function(msg,src,line){ console.error('JS ERROR: '+msg+' line '+line); return true; };

function q(sql) {
  return new Promise(function(resolve) {
    try {
      var r = AndroidDB.query(sql,'[]');
      if (!r || r==='undefined' || r==='') { resolve([]); return; }
      resolve(JSON.parse(r));
    } catch(e) { console.error('Q ERR: '+e.message+' SQL: '+sql.substring(0,80)); resolve([]); }
  });
}

var PAGE_LABELS = {
  report:'Market Report', sales:'Sales Registry',
  fliptracker:'Flip Tracker', radar:'Motivated Seller Radar',
  matchmaker:'Matchmaker', entityintel:'Entity Intelligence'
};

function openDrawer(){ document.getElementById('drawer').classList.add('open'); document.getElementById('drawerOverlay').classList.add('open'); }
function closeDrawer(){ document.getElementById('drawer').classList.remove('open'); document.getElementById('drawerOverlay').classList.remove('open'); }
function navTo(page){ closeDrawer(); switchPage(page); }

var activePage='report', loaded={};
function switchPage(page){
  var cur=document.querySelector('.page.active');
  if(cur) cur.classList.remove('active');
  var next=document.getElementById('page-'+page);
  if(next) next.classList.add('active');
  document.querySelectorAll('.drawer-item').forEach(function(el){ el.classList.toggle('active',el.dataset.page===page); });
  var ind=document.getElementById('pageIndicator');
  if(ind) ind.textContent=PAGE_LABELS[page]||page;
  activePage=page;
  if(!loaded[page]){
    loaded[page]=true;
    if(page==='report')      loadReport();
    if(page==='sales')       loadSales();
    if(page==='fliptracker') loadFlips();
    if(page==='radar')       loadRadarKPIs();
    if(page==='matchmaker')  loadMatchmakerKPIs();
    if(page==='entityintel') loadEntities();
  }
}

function fmtK(n){ var v=parseFloat(n)||0; if(!v)return'—'; if(v>=1e9)return'$'+(v/1e9).toFixed(1)+'B'; if(v>=1e6)return'$'+(v/1e6).toFixed(1)+'M'; return'$'+(v/1000).toFixed(0)+'K'; }
function fmtNum(n){ return Math.round(parseFloat(n)||0).toLocaleString(); }
function fmtPct(n){ var v=parseFloat(n)||0; return (v>=0?'+':'')+v.toFixed(1)+'%'; }
function esc(s){ return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
function scoreClass(s){ return s>=80?'hot':s>=60?'warm':'mod'; }

var _debounceTimers={};
function debounce(fn,ms){ return function(){ var k=fn.toString().substring(0,20); clearTimeout(_debounceTimers[k]); _debounceTimers[k]=setTimeout(fn,ms); }; }

function setText(id,val){ var el=document.getElementById(id); if(el) el.textContent=val; }

// ── MARKET REPORT ──────────────────────────────────────────────
async function loadReport(){
  var luc = document.getElementById('r-luc').value;
  var lucWhere = luc ? "WHERE luc='"+luc+"'" : '';
  var lucAnd   = luc ? "AND luc='"+luc+"'" : '';

  // Total sales
  var rows = await q('SELECT COUNT(*) as cnt, ROUND(AVG(CASE WHEN CAST(SalePrice AS REAL)>10000 AND CAST(SalePrice AS REAL)<50000000 AND DeedType="WD" THEN CAST(SalePrice AS REAL) END),0) as avgp FROM latest_sales '+lucWhere);
  if(rows.length){ setText('r-total', fmtNum(rows[0].cnt)); setText('r-avgprice', fmtK(rows[0].avgp)); }

  // Flip stats summary
  var fs = await q('SELECT SUM(flips) as total_flips, ROUND(AVG(avg_pct_gain),1) as avg_gain, SUM(profitable) as prof FROM flip_stats '+(luc?"WHERE luc='"+luc+"'":''));
  if(fs.length){ setText('r-flips', fmtNum(fs[0].total_flips)); setText('r-gain', fmtPct(fs[0].avg_gain)); }

  // Top flippers
  var topF = await q('SELECT grantor, SUM(flips) as cnt, ROUND(AVG(avg_pct_gain),1) as gain, ROUND(SUM(total_gain)/1000000,1) as vol FROM flip_stats '+(luc?"WHERE luc='"+luc+"' AND ":'WHERE ')+'grantor IS NOT NULL AND grantor != "" GROUP BY grantor ORDER BY cnt DESC LIMIT 10');
  var html = topF.map(function(r){
    return '<div class="card"><div class="card-name">'+esc(r.grantor.substring(0,40))+'</div><div class="card-row"><span class="card-label">Flips</span><span class="card-val">'+fmtNum(r.cnt)+'</span></div><div class="card-row"><span class="card-label">Avg Gain</span><span class="card-val">'+fmtPct(r.gain)+'</span></div><div class="card-row"><span class="card-label">Total Volume</span><span class="card-val">$'+r.vol+'M</span></div></div>';
  }).join('');
  document.getElementById('r-topflippers').innerHTML = html || '<div class="empty-state">No data</div>';
}

// ── SALES REGISTRY ─────────────────────────────────────────────
var salesPage=1, salesPerPage=20;
async function loadSales(){
  salesPage=1;
  var search=(document.getElementById('s-search').value||'').trim();
  var luc=document.getElementById('s-luc').value;
  var where=buildSalesWhere(search,luc);
  var cnt = await q('SELECT COUNT(*) as c FROM latest_sales '+where);
  var total = cnt.length ? parseInt(cnt[0].c)||0 : 0;
  setText('s-count','Showing '+Math.min(salesPerPage,total)+' of '+fmtNum(total)+' sales');
  await renderSales(where, total);
}

function buildSalesWhere(search,luc){
  var conds=[];
  if(search) conds.push('(Grantor LIKE "%'+search.replace(/"/g,'')+'%" OR SiteStreet LIKE "%'+search.replace(/"/g,'')+'%" OR SiteCity LIKE "%'+search.replace(/"/g,'')+'%")');
  if(luc) conds.push('luc="'+luc+'"');
  return conds.length ? 'WHERE '+conds.join(' AND ') : '';
}

async function renderSales(where, total){
  var offset=(salesPage-1)*salesPerPage;
  var rows = await q('SELECT Account,SaleDate,SalePrice,DeedType,Grantor,SiteStreet,SiteCity,luc FROM latest_sales '+where+' ORDER BY SaleDate DESC LIMIT '+salesPerPage+' OFFSET '+offset);
  var html = rows.map(function(r){
    return '<div class="card"><div class="card-name">'+esc((r.SiteStreet||'')+(r.SiteCity?' · '+r.SiteCity:''))+'</div><div class="card-row"><span class="card-label">Grantor</span><span class="card-val">'+esc((r.Grantor||'').substring(0,30))+'</span></div><div class="card-row"><span class="card-label">Sale Price</span><span class="card-val" style="color:var(--teal)">'+fmtK(r.SalePrice)+'</span></div><div class="card-row"><span class="card-label">Date</span><span class="card-val">'+esc(r.SaleDate||'')+'</span></div><div class="card-row"><span class="card-label">Deed / LUC</span><span class="card-val">'+esc(r.DeedType||'')+(r.luc?' · '+r.luc:'')+'</span></div></div>';
  }).join('');
  document.getElementById('s-results').innerHTML = html || '<div class="empty-state">No sales found</div>';
  renderPagination('s-pagination', total, salesPerPage, salesPage, function(p){ salesPage=p; renderSales(where,total); });
}

// ── FLIP TRACKER ───────────────────────────────────────────────
async function loadFlips(){
  var luc=document.getElementById('ft-luc').value;
  var where = luc ? "WHERE luc='"+luc+"'" : '';
  var stats = await q('SELECT SUM(flips) as total, ROUND(AVG(avg_pct_gain),1) as gain, SUM(profitable) as prof, ROUND(AVG(avg_hold_days)/365.0,1) as hold FROM flip_stats '+where);
  if(stats.length){
    setText('ft-total', fmtNum(stats[0].total));
    setText('ft-gain', fmtPct(stats[0].gain));
    setText('ft-prof', fmtNum(stats[0].prof));
    setText('ft-hold', (stats[0].hold||0)+'yr');
  }
  var top = await q('SELECT grantor, SUM(flips) as cnt, ROUND(AVG(avg_pct_gain),1) as gain, ROUND(SUM(IF(total_gain>0,total_gain,0))/1000000,2) as profit_m FROM flip_stats '+(where?where+' AND ':'WHERE ')+'grantor IS NOT NULL AND grantor!="" GROUP BY grantor ORDER BY cnt DESC LIMIT 20');
  var html = top.map(function(r){
    var gainClass = parseFloat(r.gain)>=0?'pos':'neg';
    return '<div class="flip-card"><div class="card-name">'+esc(r.grantor.substring(0,40))+'</div><div class="card-row"><span class="card-label">Flips</span><span class="flip-gain '+gainClass+'">'+fmtNum(r.cnt)+'</span></div><div class="card-row"><span class="card-label">Avg Gain</span><span class="card-val">'+fmtPct(r.gain)+'</span></div><div class="card-row"><span class="card-label">Total Profit</span><span class="card-val">$'+r.profit_m+'M</span></div></div>';
  }).join('');
  document.getElementById('ft-results').innerHTML = html || '<div class="empty-state">No flips found</div>';
}

// ── RADAR ──────────────────────────────────────────────────────
var radarScoreFilter='', radarPage=1, radarPerPage=20;

async function loadRadarKPIs(){
  var rows = await q('SELECT COUNT(*) as total, SUM(CASE WHEN score>=80 THEN 1 ELSE 0 END) as hot, SUM(CASE WHEN score>=60 THEN 1 ELSE 0 END) as warm, SUM(CASE WHEN Homestead="N" THEN 1 ELSE 0 END) as inv FROM motivated_sellers');
  if(rows.length){
    setText('rad-total', fmtNum(rows[0].total));
    setText('rad-hot', fmtNum(rows[0].hot));
    setText('rad-warm', fmtNum(rows[0].warm));
    setText('rad-inv', fmtNum(rows[0].inv));
  }
  loadRadar();
}

function setRadarFilter(type,val,btn){
  radarScoreFilter=val; radarPage=1;
  document.querySelectorAll('#rad-score-filters .filter-btn').forEach(function(b){ b.classList.remove('active'); });
  btn.classList.add('active');
  loadRadar();
}

function buildRadarWhere(){
  var conds=[];
  if(radarScoreFilter==='hot') conds.push('score>=80');
  else if(radarScoreFilter==='warm') conds.push('score>=60 AND score<80');
  else if(radarScoreFilter==='mod') conds.push('score>=40 AND score<60');
  var search=(document.getElementById('rad-search').value||'').trim();
  if(search) conds.push('(CurrentOwner LIKE "%'+search.replace(/"/g,'')+'%" OR SiteStreet LIKE "%'+search.replace(/"/g,'')+'%" OR SiteCity LIKE "%'+search.replace(/"/g,'')+'%")');
  return conds.length ? 'WHERE '+conds.join(' AND ') : '';
}

async function loadRadar(){
  var where=buildRadarWhere();
  var cnt = await q('SELECT COUNT(*) as c FROM motivated_sellers '+where);
  var total = cnt.length ? parseInt(cnt[0].c)||0 : 0;
  setText('rad-count','Showing '+Math.min(radarPerPage,total)+' of '+fmtNum(total)+' candidates');
  await renderRadar(where,total);
}

async function renderRadar(where,total){
  var offset=(radarPage-1)*radarPerPage;
  var rows = await q('SELECT id,Account,score,CurrentOwner,SiteNum,SiteStreet,SiteCity,SalePrice,JustValue,PremiumPaid,days_held,yr_bought,Homestead,is_llc_owner,price_tier,MailState FROM motivated_sellers '+where+' ORDER BY score DESC LIMIT '+radarPerPage+' OFFSET '+offset);
  var html = rows.map(function(r){
    var sc=scoreClass(r.score);
    var addr=[(r.SiteNum||''),(r.SiteStreet||'')].filter(Boolean).join(' ');
    var badges='';
    if(r.is_llc_owner=='1') badges+='<span class="badge badge-llc">LLC</span>';
    badges+=r.Homestead==='N'?'<span class="badge badge-inv">INVESTOR</span>':'<span class="badge badge-hs">HOMESTEAD</span>';
    if(r.MailState && r.MailState!=='FL') badges+='<span class="badge badge-mod">'+esc(r.MailState)+'</span>';
    return '<div class="radar-card '+sc+'"><div class="radar-header"><span class="score-big '+sc+'">'+r.score+'</span><div>'+badges+'</div></div><div class="radar-owner">'+esc(r.CurrentOwner||'—')+'</div><div class="radar-addr">'+esc(addr+' · '+(r.SiteCity||''))+'</div><div class="radar-stats"><div><div class="radar-stat-label">PAID</div><div class="radar-stat-val">'+fmtK(r.SalePrice)+'</div></div><div><div class="radar-stat-label">JUST VAL</div><div class="radar-stat-val">'+fmtK(r.JustValue)+'</div></div><div><div class="radar-stat-label">PREMIUM</div><div class="radar-stat-val">+'+(parseFloat(r.PremiumPaid)||0).toFixed(0)+'%</div></div><div><div class="radar-stat-label">HELD</div><div class="radar-stat-val">'+((parseInt(r.days_held)||0)/365).toFixed(1)+'yr</div></div><div><div class="radar-stat-label">YR BOUGHT</div><div class="radar-stat-val">'+(r.yr_bought||'—')+'</div></div><div><div class="radar-stat-label">TIER</div><div class="radar-stat-val">'+esc(r.price_tier||'—')+'</div></div></div></div>';
  }).join('');
  document.getElementById('rad-results').innerHTML = html || '<div class="empty-state">No candidates found</div>';
  renderPagination('rad-pagination',total,radarPerPage,radarPage,function(p){ radarPage=p; renderRadar(where,total); });
}

// ── MATCHMAKER ─────────────────────────────────────────────────
var mmPage=1, mmPerPage=20;

async function loadMatchmakerKPIs(){
  var rows = await q('SELECT COUNT(*) as total, SUM(CASE WHEN BuyScore>=70 THEN 1 ELSE 0 END) as hot, SUM(IsEntity) as entity, ROUND(AVG(CAST(BuyScore AS REAL)),1) as avgscore FROM motivated_buyers');
  if(rows.length){
    setText('mm-total', fmtNum(rows[0].total));
    setText('mm-hot', fmtNum(rows[0].hot));
    setText('mm-entity', fmtNum(rows[0].entity));
    setText('mm-score', rows[0].avgscore||'—');
  }
  loadMatchmaker();
}

async function loadMatchmaker(){
  mmPage=1;
  var search=(document.getElementById('mm-search').value||'').trim();
  var where=search?'WHERE BuyerName LIKE "%'+search.replace(/"/g,'')+'%"':'';
  var cnt = await q('SELECT COUNT(*) as c FROM motivated_buyers '+where);
  var total = cnt.length ? parseInt(cnt[0].c)||0 : 0;
  setText('mm-count','Showing '+Math.min(mmPerPage,total)+' of '+fmtNum(total)+' buyers');
  await renderMatchmaker(where,total);
}

async function renderMatchmaker(where,total){
  var offset=(mmPage-1)*mmPerPage;
  var rows = await q('SELECT id,BuyerName,IsEntity,TotalProperties,AvgPrice,BuyScore,PrimaryCity,PriceTier,MailState,LastAcquisition FROM motivated_buyers '+where+' ORDER BY BuyScore DESC LIMIT '+mmPerPage+' OFFSET '+offset);
  var html = rows.map(function(r){
    var sc=parseInt(r.BuyScore)||0;
    var scClass=sc>=75?'red':sc>=60?'coral':'gold';
    return '<div class="card"><div class="card-name">'+esc(r.BuyerName||'—')+'</div><div class="card-row"><span class="card-label">Buy Score</span><span class="card-val" style="color:var(--'+scClass+')">'+sc+'</span></div><div class="card-row"><span class="card-label">Properties</span><span class="card-val">'+fmtNum(r.TotalProperties)+'</span></div><div class="card-row"><span class="card-label">Avg Price</span><span class="card-val">'+fmtK(r.AvgPrice)+'</span></div><div class="card-row"><span class="card-label">Primary City</span><span class="card-val">'+esc(r.PrimaryCity||'—')+'</span></div><div class="card-row"><span class="card-label">Last Buy</span><span class="card-val">'+esc(r.LastAcquisition||'—')+'</span></div>'+(r.MailState&&r.MailState!=='FL'?'<div class="card-row"><span class="card-label">Mail State</span><span class="card-val badge badge-mod">'+esc(r.MailState)+'</span></div>':'')+'</div>';
  }).join('');
  document.getElementById('mm-results').innerHTML = html || '<div class="empty-state">No buyers found</div>';
  renderPagination('mm-pagination',total,mmPerPage,mmPage,function(p){ mmPage=p; renderMatchmaker(where,total); });
}

// ── ENTITY INTEL ───────────────────────────────────────────────
var entityFilter='', entityPage=1, entityPerPage=20;

function setEntityFilter(type,btn){
  entityFilter=type; entityPage=1;
  document.querySelectorAll('.filter-bar .filter-btn').forEach(function(b){ b.classList.remove('active'); });
  btn.classList.add('active');
  loadEntities();
}

async function loadEntities(){
  entityPage=1;
  var search=(document.getElementById('ei-search').value||'').trim();
  var where=buildEntityWhere(search);
  var cnt = await q('SELECT COUNT(*) as c FROM entity_intelligence '+where);
  var total = cnt.length ? parseInt(cnt[0].c)||0 : 0;
  setText('ei-count','Showing '+Math.min(entityPerPage,total)+' of '+fmtNum(total)+' entities');
  await renderEntities(where,total);
}

function buildEntityWhere(search){
  var conds=[];
  if(entityFilter) conds.push('entity_type="'+entityFilter.replace(/"/g,'')+'"');
  if(search) conds.push('display_name LIKE "%'+search.replace(/"/g,'')+'%"');
  return conds.length?'WHERE '+conds.join(' AND '):'';
}

async function renderEntities(where,total){
  var offset=(entityPage-1)*entityPerPage;
  var rows = await q('SELECT id,display_name,entity_type,county_count,total_txn,total_vol_m,sara_txn,sara_vol_m,first_seen,last_seen FROM entity_intelligence '+where+' ORDER BY total_txn DESC LIMIT '+entityPerPage+' OFFSET '+offset);
  var html = rows.map(function(r){
    var typeKey=(r.entity_type||'Other').replace(/[^a-zA-Z]/g,'');
    return '<div class="entity-card"><div class="entity-name">'+esc(r.display_name||'—')+'</div><span class="entity-type entity-type-'+typeKey+'">'+esc(r.entity_type||'Other')+'</span><div class="card-row"><span class="card-label">Total Transactions</span><span class="card-val">'+fmtNum(r.total_txn)+'</span></div><div class="card-row"><span class="card-label">Total Volume</span><span class="card-val">'+fmtK((parseFloat(r.total_vol_m)||0)*1e6)+'</span></div><div class="card-row"><span class="card-label">Sarasota Txn</span><span class="card-val">'+fmtNum(r.sara_txn)+'</span></div><div class="card-row"><span class="card-label">Counties</span><span class="card-val">'+fmtNum(r.county_count)+'</span></div><div class="card-row"><span class="card-label">Active</span><span class="card-val">'+esc(r.first_seen||'—')+' → '+esc(r.last_seen||'—')+'</span></div></div>';
  }).join('');
  document.getElementById('ei-results').innerHTML = html || '<div class="empty-state">No entities found</div>';
  renderPagination('ei-pagination',total,entityPerPage,entityPage,function(p){ entityPage=p; renderEntities(where,total); });
}

// ── PAGINATION ─────────────────────────────────────────────────
function renderPagination(elId,total,perPage,current,cb){
  var el=document.getElementById(elId);
  if(!el) return;
  var pages=Math.ceil(total/perPage);
  if(pages<=1){ el.innerHTML=''; return; }
  var html='<button class="page-btn" '+(current<=1?'disabled':'')+' onclick="('+cb.toString()+')('+Math.max(1,current-1)+')">‹</button>';
  var start=Math.max(1,current-2), end=Math.min(pages,current+2);
  if(start>1) html+='<button class="page-btn" onclick="('+cb.toString()+')(1)">1</button>'+(start>2?'<span class="page-info">…</span>':'');
  for(var p=start;p<=end;p++) html+='<button class="page-btn'+(p===current?' active':'')+'" onclick="('+cb.toString()+')('+p+')">'+p+'</button>';
  if(end<pages) html+=(end<pages-1?'<span class="page-info">…</span>':'')+'<button class="page-btn" onclick="('+cb.toString()+')('+pages+')">'+pages+'</button>';
  html+='<button class="page-btn" '+(current>=pages?'disabled':'')+' onclick="('+cb.toString()+')('+Math.min(pages,current+1)+')">›</button>';
  html+='<div class="page-info">Page '+current+' of '+pages+'</div>';
  el.innerHTML=html;
}

// ── INIT ───────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', function(){ switchPage('report'); });
