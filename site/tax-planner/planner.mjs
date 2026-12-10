import { defaults, runModel, validateInputs, warningsFor, forecastCsv } from './model.mjs';
  const money=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0}).format(Number.isFinite(n)?n:0);
  const signedMoney=n=>(n<0?'('+money(-n)+')':money(n));
  const safeNum=v=>Number.isFinite(Number(v))?Number(v):0;
  const el=id=>document.getElementById(id);
  const years=Array.from({length:14},(_,i)=>2027+i);
  let future={};
  function seedFuture(){future={};years.forEach((year,i)=>{future[year]={st:0,lt:0};});}
  seedFuture();
  function inputs() {
    const d = {};
    for (const key of Object.keys(defaults)) {
      const input = el(key);
      if (key === 'niit') d[key] = input.checked;
      else if (['filing', 'term', 'deductionMode'].includes(key)) d[key] = input.value;
      else d[key] = input.value.trim() === '' ? NaN : Number(input.value);
    }
    return d;
  }
  function createSvg(tag,attrs,parent){const item=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs||{}))item.setAttribute(k,v);parent.appendChild(item);return item;}
  function plotChart(model){const svg=el('chart');svg.replaceChildren();const rows=model.rows;const W=780,H=245,left=64,right=15,top=19,bottom=35,w=W-left-right,h=H-top-bottom;const all=[...rows.map(r=>r.carry),...rows.map(r=>r.hold.stCarry+r.hold.ltCarry),0],max=Math.max(1000,...all)*1.13;const x=i=>left+(rows.length===1?0:i/(rows.length-1))*w,y=v=>top+h-(v/max)*h;
    for(let i=0;i<=4;i++){const val=max*i/4,yy=y(val);createSvg('line',{x1:left,y1:yy,x2:W-right,y2:yy,stroke:'var(--line)','stroke-width':1},svg);const text=createSvg('text',{x:left-11,y:yy+4,'text-anchor':'end',fill:'var(--ink)','font-size':12},svg);text.textContent=val>=1000?'$'+Math.round(val/1000)+'k':'$'+Math.round(val);}
    rows.forEach((r,i)=>{if(rows.length>10&&i%2&&i!==rows.length-1)return;const text=createSvg('text',{x:x(i),y:H-11,'text-anchor':'middle',fill:'var(--ink)','font-size':12},svg);text.textContent=r.year;});
    function path(fn){return rows.map((r,i)=>(i===0?'M':'L')+x(i).toFixed(1)+' '+y(fn(r)).toFixed(1)).join(' ');}
    createSvg('path',{d:path(r=>r.hold.stCarry+r.hold.ltCarry),fill:'none',stroke:'var(--line)','stroke-width':2.5,'stroke-linejoin':'round','stroke-dasharray':'6 6'},svg);
    createSvg('path',{d:path(r=>r.carry),fill:'none',stroke:'var(--ink)','stroke-width':3.5,'stroke-linejoin':'round','stroke-linecap':'round'},svg);
    rows.forEach((r,i)=>{createSvg('circle',{cx:x(i),cy:y(r.carry),r:3.5,fill:'var(--ink)',stroke:'var(--paper)','stroke-width':1.1},svg);});
  }
  function renderFutureRows(){const grid=el('futureRows');grid.querySelectorAll('.year-data').forEach(n=>n.remove());for(const year of years.filter(year=>year<2026+Number(el('horizon').value))){const y=document.createElement('div');y.className='year year-data';y.textContent=year;const a=document.createElement('div');a.className='money-input year-data';const b=document.createElement('div');b.className='money-input year-data';for(const [kind,container] of [['st',a],['lt',b]]){const inp=document.createElement('input');inp.className='input';inp.type='number';inp.step='0.01';inp.setAttribute('aria-label',year+' '+kind+' net capital gain or loss');inp.value=future[year][kind];inp.dataset.year=year;inp.dataset.kind=kind;container.appendChild(inp);}grid.append(y,a,b);} }
  let lastModel;
  let donationPreset='all';
  const num=id=>Math.max(0,safeNum(el(id).value));
  function setPreset(preset){
    donationPreset=preset;
    for(const [id,kind] of [['noGift','none'],['halfProceeds','half'],['allProceeds','all']]){
      const on=preset===kind;
      el(id).classList.toggle('selected',on);
      el(id).setAttribute('aria-pressed',String(on));
    }
  }
  function linkedDonation(){
    if(donationPreset==='custom')return;
    const net=Math.max(0,num('price')-num('fees'));
    el('donate').value=donationPreset==='all'?Math.round(net*100)/100:donationPreset==='half'?Math.round(net*50)/100:0;
  }
  function giftSet(preset){setPreset(preset);linkedDonation();render();}
  function bar(id,amount,scale){el(id).style.width=(Math.max(0,amount)/Math.max(1,scale)*100).toFixed(2)+'%';}
  function render() {
    const d = inputs();
    const errors = validateInputs(d, future);
    const notice = el('warning');
    document.querySelectorAll('[data-estimate]').forEach(section => { section.hidden = errors.length > 0; });
    el('exportCsv').disabled = errors.length > 0;
    if (errors.length) {
      lastModel = null;
      notice.textContent = errors.join(' ');
      notice.hidden = false;
      for (const id of ['saleLoss', 'saleNet', 'giftPct']) el(id).textContent = '—';
      return;
    }
    const model = runModel(d, future);
    lastModel = model;
    const warnings = warningsFor(d, model);
    notice.textContent = warnings.join(' ');
    notice.hidden = warnings.length === 0;
    el('itemizeChoice').checked=d.deductionMode==='itemize';el('standardChoice').checked=d.deductionMode==='standard';
    el('deductionDescription').textContent=d.deductionMode==='itemize'?'Assumes '+money(d.otherItemized)+' in other itemized deductions (edit below). The 2026 charitable floor is 0.5% of AGI.':'2026: qualifying cash gifts can add up to '+money(d.filing==='mfj'?2000:1000)+' beyond the standard deduction.';
    el('itemizedExtra').hidden=false;
    el('feeSetting').textContent=money(d.fees)+' fees / '+(d.term==='lt'?'held more than 1 year':'held 1 year or less');
    el('saleLoss').textContent=money(model.loss);
    el('saleLossMirror').textContent=money(model.loss);
    el('saleNet').textContent=money(model.netProceeds);
    el('giftPct').textContent=model.netProceeds>0?Math.round(d.donate/model.netProceeds*100)+'% of proceeds':'No sale proceeds';
    el('giveAmount').textContent=money(d.donate);
    el('saved26').textContent=signedMoney(model.total26);
    el('lossOnly').textContent=signedMoney(model.loss26);
    el('both').textContent=signedMoney(model.total26);
    el('giftOnly').textContent=signedMoney(model.gift26);
    el('giftBenefit').textContent=signedMoney(model.gift26);
    const cost=d.donate-model.gift26;
    el('giftCost').textContent=signedMoney(cost);
    el('lossExplanation').textContent='Estimated 2026 federal tax relief from the sale alone';
    el('giftInterpret').textContent=d.donate<=0?'Choose a cash donation above to see its separate tax effect.':model.gift26>.5?'Giving '+money(d.donate)+' could reduce your 2026 federal tax by another '+money(model.gift26)+'.':model.gift26<-.5?'With these inputs, the donation is not projected to reduce 2026 federal taxes.':'This gift is not projected to create additional 2026 federal tax savings under these inputs.';
    el('costSub').textContent='Donation minus additional 2026 tax savings; not a measure of total after-tax wealth';
    el('summaryDeduction').textContent=d.deductionMode==='itemize'?'Itemizing':'Standard deduction';
    const maxBar=Math.max(1,model.loss26,model.total26);
    bar('barHarvest',model.loss26,maxBar);bar('barGiving',model.total26,maxBar);
    el('forecastSummary').textContent=signedMoney(model.horizonSaved);
    el('horizonSaved').textContent=signedMoney(model.horizonSaved);
    el('horizonLoss').textContent=signedMoney(model.horizonLoss);
    el('horizonGift').textContent=signedMoney(model.horizonGift);
    el('horizonCarry').textContent=money(model.horizonCarry);
    el('horizonYears').textContent='2026–'+model.yearEnd;
    el('forecastBody').innerHTML=model.rows.map(r=>`<tr><td><strong>${r.year}</strong></td><td>${money(r.give.net.gainOffset)}</td><td>${money(r.give.net.lossUsed)}</td><td>${money(r.give.stCarry)}</td><td>${money(r.give.ltCarry)}</td><td>${money(r.give.charCarry)}</td><td>${signedMoney(r.lossSavings)}</td><td>${signedMoney(r.giftSavings)}</td><td>${signedMoney(r.totalSavings)}</td></tr>`).join('');
    plotChart(model);
  }
  for(const k of Object.keys(defaults)){
    el(k).addEventListener('input',()=>{if(k==='price'||k==='fees')linkedDonation();if(k==='horizon')renderFutureRows();if(k==='donate')setPreset('custom');render();});
    el(k).addEventListener('change',()=>{if(k==='horizon')renderFutureRows();render();});
  }
  for(const radio of document.querySelectorAll('input[name="deduction-choice"]'))radio.addEventListener('change',()=>{if(radio.checked){el('deductionMode').value=radio.value;render();}});
  el('futureRows').addEventListener('input',ev=>{if(ev.target?.dataset?.year){future[ev.target.dataset.year][ev.target.dataset.kind]=ev.target.value.trim()===''?NaN:Number(ev.target.value);render();}});
  el('allProceeds').addEventListener('click',()=>giftSet('all'));
  el('halfProceeds').addEventListener('click',()=>giftSet('half'));
  el('noGift').addEventListener('click',()=>giftSet('none'));
  el('reset').addEventListener('click',()=>{for(const [k,v] of Object.entries(defaults)){if(k==='niit')el(k).checked=v;else el(k).value=v;}seedFuture();renderFutureRows();setPreset('all');linkedDonation();document.querySelectorAll('.advanced-drawer').forEach(d=>d.open=false);render();});
  el('exportCsv').addEventListener('click',()=>{
    if(!lastModel)return;
    const csv=forecastCsv(lastModel);
    const blob=new Blob([csv],{type:'text/csv;charset=utf-8'});
    const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='tax-loss-giving-forecast.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  renderFutureRows();setPreset('all');linkedDonation();render();
  if(window.parent!==window && 'ResizeObserver' in window){const notifyHeight=()=>window.parent.postMessage({type:'tax-giving-widget-height',height:Math.ceil(document.querySelector('.shell').getBoundingClientRect().height)},'*');new ResizeObserver(notifyHeight).observe(document.body);window.addEventListener('load',notifyHeight);notifyHeight();}
