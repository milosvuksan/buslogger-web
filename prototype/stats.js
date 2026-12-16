let rhythm='Weekday',stationView='Visits';
const weekdays=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const weekday=r=>weekdays[(new Date(r.date+'T12:00').getDay()+6)%7];
const rideMonth=r=>r.date.slice(0,7);
const monthName=key=>new Date(key+'-01T12:00').toLocaleDateString('en-GB',{month:'short',year:'numeric'});
const rideHour=r=>r.start&&r.start.slice(0,2);
const vehicleKey=r=>r.bus&&[r.city,r.mode,r.bus.toUpperCase()].join('|');
const lineKey=r=>r.line&&[r.city,r.mode,r.line].join('|');
function frequencies(rows,key){
  const groups=new Map();
  for(const r of rows){
    const name=key(r);
    if(!name)continue;
    if(!groups.has(name))groups.set(name,{name,r,n:0});
    groups.get(name).n++;
  }
  return [...groups.values()].sort((a,b)=>b.n-a.n);
}
function favorite(label,groups,format=g=>h(g.name),value=n=>n+(n===1?' ride':' rides')){
  const best=groups[0];
  if(!best)return `<div><small>${label}</small><strong>—</strong></div>`;
  const tied=groups.filter(g=>g.n===best.n);
  const suffix=tied.length>1?` · ${tied.length} tied`:'';
  return `<div><div><small>${label}</small><strong>${format(best)}</strong></div>
    <span>${value(best.n)}${suffix}</span></div>`;
}
function activity(rows){
  const counts=frequencies(rows,rhythm==='Weekday'?weekday:rhythm==='Month'?rideMonth:rideHour);
  const labels=rhythm==='Weekday'?weekdays:rhythm==='Month'?counts.map(g=>g.name).sort():
    Array.from({length:24},(_,i)=>String(i).padStart(2,'0'));
  const max=counts[0]?.n;
  const bars=labels.map(key=>{
    const n=counts.find(g=>g.name===key)?.n||0;
    const name=rhythm==='Month'?monthName(key):rhythm==='Hour'?key+':00':key;
    const short=rhythm==='Month'?`<em>${name.slice(0,3)}<br>’${name.slice(-2)}</em>`:name.slice(0,rhythm==='Hour'?2:3);
    return `<div class="${n===max?'high':''}" title="${name}, ${n} rides" aria-label="${name}, ${n} rides">
      <span>${n||''}</span><b style="height:${n?Math.max(3,Math.round(n/max*128)):2}px"></b>${short}</div>`;
  }).join('');
  const hours=rows.filter(rideHour);
  const note=rhythm==='Hour'?`${hours.length} rides with a boarding time`:rhythm==='Month'?'Rides by month with recorded activity':'Rides by boarding day';
  return `<section class="panel activity">
    ${heading('Ride patterns',segment(['Weekday','Month','Hour'],rhythm,'rhythm'))}
    ${max?`<div class="bars" tabindex="0" aria-label="${note}"><div class="chart ${rhythm}">${bars}</div></div>
      <small>${note}</small>`:'<p class="empty">No boarding times recorded.</p>'}
    ${hours.length?heatmap(hours):''}
  </section>`;
}
function heatmap(rows){
  const grid=weekdays.map(()=>Array(24).fill(0));
  for(const r of rows)grid[weekdays.indexOf(weekday(r))][+rideHour(r)]++;
  const max=Math.max(...grid.flat());
  function half(start){
    const hours=Array.from({length:12},(_,i)=>start+i);
    return `<table><thead><tr><th></th>${hours.map(i=>`<th>${i}</th>`).join('')}</tr></thead>
    <tbody>${grid.map((counts,i)=>`<tr><th>${weekdays[i].slice(0,3)}</th>${hours.map(j=>{
      const n=counts[j];
      return `<td style="--level:${Math.round(n/max*44)}%" title="${weekdays[i]} ${j}:00, ${n} rides">${n||''}</td>`;
    }).join('')}</tr>`).join('')}</tbody></table>`;
  }
  return `<details><summary>Boardings by day and hour ${icon('chevron-down',16)}</summary>
    <div class="heat">${half(0)}${half(12)}</div></details>`;
}
function stopRanking(rows){
  const items=[];
  for(const r of rows){
    const from=guideStop(r.city,r.from),to=guideStop(r.city,r.to);
    if(stationView==='Pairs'){
      if(from&&to)items.push({city:r.city,name:from+' → '+to});
    }else{
      if(from&&stationView!=='Exited')items.push({city:r.city,name:from});
      if(to&&stationView!=='Boarded')items.push({city:r.city,name:to});
    }
  }
  const ranked=frequencies(items,s=>s.city+'|'+stopText(s.name));
  return `<section class="panel stops">${heading('Frequent stops')}
    <div class="switch">${segment(['Visits','Boarded','Exited','Pairs'],stationView,'station-view')}</div>
    ${ranked.slice(0,8).map(({r,n})=>`<div class="rank">${icon('map-pin',17)}<div><strong>${h(r.name)}</strong><small>${r.city}</small></div><span>${n}</span></div>`).join('')||
      '<p class="empty">No stops recorded for this view.</p>'}
    <small>${{Visits:'Boardings and exits combined',Boarded:'Where you started your rides',Exited:'Where you finished your rides',Pairs:'Rides with both stops, in travel order'}[stationView]}</small>
  </section>`;
}
function logStats(entries){
  const ids=frequencies(entries,vehicleKey),numbered=entries.filter(vehicleKey).length;
  const days=[...new Set(entries.map(r=>Date.parse(r.date)/86400000))];
  let streak=days.length?1:0,gap=0;
  for(let i=1;i<days.length;i++){
    const delta=days[i-1]-days[i];
    if(streak===i&&delta===1)streak++;
    gap=Math.max(gap,delta);
  }
  function breakdown(title,rows,key,format=g=>h(g.name)){
    const list=frequencies(rows,key).slice(0,8);
    if(!list.length)return '';
    return `<div><h3>${title}</h3>${list.map(g=>`<div>${format(g)}<b>${g.n}</b></div>`).join('')}</div>`;
  }
  const fleet=r=>/^(7|8|9|10|11)\d{2}$/.test(r.bus)?r.bus.slice(0,-2)+'xx':r.bus?'Other':'';
  const sightings=entries.filter(r=>r.kind==='Sighting').length;
  return `<section class="panel log-stats">${heading('Logbook',`<small>Includes ${sightings} ${sightings===1?'sighting':'sightings'}</small>`)}
    <div class="measures">${measures([[entries.length,'Entries'],[frequencies(entries,lineKey).length,'Unique lines'],[ids.length,'Unique vehicles'],[numbered?Math.floor((numbered-ids.length)*100/numbered)+'%':'—','Repeat rate'],
      [streak,'Latest streak (days)'],[days.length>1?gap:'—','Longest gap (days)']])}</div>
    <details><summary>Fleet and activity breakdown ${icon('chevron-down',16)}</summary>
    <div class="breakdowns">
      ${breakdown('Top lines',entries,lineKey,g=>h(g.r.line)+' · '+g.r.city)}
      ${breakdown('Top models',entries,r=>r.model)}
      ${breakdown('Bus size',entries.filter(r=>r.mode==='Bus'),r=>r.size||'Unknown')}
      ${breakdown('Novi Sad fleet',entries.filter(r=>r.city===ns),fleet)}
      ${breakdown('Belgrade fleet',entries.filter(r=>r.city===bg&&r.bus),r=>r.mode)}
      ${breakdown('Transport modes',entries,r=>r.mode)}
      ${breakdown('Weekdays',entries,weekday)}
      ${breakdown('Busiest months',entries,rideMonth,g=>monthName(g.name))}
    </div>
    <p>Repeat rate is the share of numbered entries on vehicles logged earlier in this period. The streak ends on the latest log date.</p>
    </details></section>`;
}
const measures=values=>values.map(([value,label])=>`<div><strong>${value}</strong>${label}</div>`).join('');
function vehicleRecords(rides){
  const groups=frequencies(rides,vehicleKey);
  if(!groups.length)return '';
  const times=new Map();
  for(const ride of rides){
    const key=vehicleKey(ride);
    if(key)times.set(key,(times.get(key)||0)+minutes(ride));
  }
  const vehicle=g=>'#'+h(g.r.bus)+' · '+g.r.city;
  const byTime=groups.map(g=>({...g,n:times.get(g.name)})).filter(g=>g.n).sort((a,b)=>b.n-a.n);
  return `<div class="vehicle-records">
    ${favorite('Most ridden vehicle',groups,vehicle)}
    ${favorite('Most time on one vehicle',byTime,vehicle,duration)}
  </div>`;
}
function stats(){
  const entries=periodRows(current(),period),rides=entries.filter(r=>r.kind==='Ride');
  const timed=rides.filter(minutes).sort((a,b)=>minutes(b)-minutes(a));
  const total=timed.reduce((n,r)=>n+minutes(r),0),n=timed.length;
  const median=n?Math.round((minutes(timed[Math.floor(n/2)])+minutes(timed[Math.floor((n-1)/2)]))/2):0;
  const active=new Set(rides.map(r=>r.date)).size;
  const periods=['This week','Last 7 days','This month','This year','All time'];
  return `<div class="toolbar periods">${segment(periods,period,'period')}
    <select id="stats-period" aria-label="Stats period">${selectOptions(periods,period)}</select></div>
    <div class="insights">
    <section class="panel stat-grid">
      ${measures([[rides.length,'Rides'],[duration(total),'Time on board'],[active,'Active days'],[n?duration(Math.round(total/n)):'—','Average ride']])}
    </section>
    ${rides.length?`<div class="patterns">
      <section class="panel frequent">${heading('Most frequent')}
        ${favorite('Line',frequencies(rides,lineKey),g=>badge(g.r)+' '+g.r.city)}
        ${favorite('Month',frequencies(rides,rideMonth),g=>monthName(g.name))}
        ${favorite('Day of the week',frequencies(rides,weekday))}
        ${favorite('Boarding hour',frequencies(rides,rideHour),g=>g.name+':00 – '+g.name+':59')}
      </section>
      ${activity(rides)}
    </div>
    <div class="comparisons">
      <section class="panel rankings">${heading('Rankings',segment(['Rides','Time'],metric,'metric'))}
        <div class="switch">${segment(['Lines','Vehicles'],ranking,'ranking')}</div>
        ${topRows(rides,20)}</section>
      ${stopRanking(rides)}
    </div>
    <section class="panel timing">${heading('Ride time')}
      <div class="measures">${measures([[n+' / '+rides.length,'Timed rides'],[Math.round(100*n/rides.length)+'%','Time coverage'],[n?duration(median):'—','Median ride'],[(rides.length/active).toFixed(1),'Rides per active day']])}</div>
      ${vehicleRecords(rides)}
      ${n?`<h3>Longest ride${minutes(timed[1]||{})===minutes(timed[0])?' · '+timed.filter(r=>minutes(r)===minutes(timed[0])).length+' tied':''}</h3>${row(timed[0])}`:''}
      <p>Rides count on the boarding date. Only rides with a recorded duration contribute to time statistics. Sightings are excluded.</p>
    </section>`:'<p class="panel empty">No rides in this period. Try a different city or date range.</p>'}
    ${entries.length?logStats(entries):''}</div>`;
}
