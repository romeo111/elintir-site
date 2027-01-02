(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const KYIV = "Europe/Kyiv";
  let FIRST = "", LAST = "";
  let dataManifest = null;
  const THREAT_NAMES = {
    drones:"drones",unspecified_missiles:"missiles (unspecified)",ballistic_missiles:"ballistic missiles",
    cruise_missiles:"cruise missiles",guided_aerial_bombs:"guided bombs",
    tactic_aircraft_activity:"tactical aircraft",strategic_aircraft_activity:"strategic aircraft",
    mig31k_departure:"MiG-31K",air_defense:"air defence",unknown:"unspecified threat"
  };
  const fmtDate = new Intl.DateTimeFormat("en-GB",{timeZone:KYIV,day:"numeric",month:"long",year:"numeric"});
  const fmtShortDate = new Intl.DateTimeFormat("en-GB",{timeZone:KYIV,day:"2-digit",month:"2-digit"});
  const fmtClock = new Intl.DateTimeFormat("en-GB",{timeZone:KYIV,hour:"2-digit",minute:"2-digit",hour12:false});
  const fmtDateTime = new Intl.DateTimeFormat("en-GB",{timeZone:KYIV,day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false});
  const clockParts = new Intl.DateTimeFormat("en-GB",{timeZone:KYIV,hour:"2-digit",minute:"2-digit",hour12:false});
  const plural = (n,one,few,many) => n===1?one:many, NAMES = {"\u0411\u043e\u0440\u0438\u0441\u043f\u0456\u043b\u044c\u0441\u044c\u043a\u0438\u0439 \u0440\u0430\u0439\u043e\u043d":"Boryspil district","\u0411\u0440\u043e\u0432\u0430\u0440\u0441\u044c\u043a\u0438\u0439 \u0440\u0430\u0439\u043e\u043d":"Brovary district","\u0411\u0443\u0447\u0430\u043d\u0441\u044c\u043a\u0438\u0439 \u0440\u0430\u0439\u043e\u043d":"Bucha district","\u0411\u0456\u043b\u043e\u0446\u0435\u0440\u043a\u0456\u0432\u0441\u044c\u043a\u0438\u0439 \u0440\u0430\u0439\u043e\u043d":"Bila Tserkva district","\u0412\u0438\u0448\u0433\u043e\u0440\u043e\u0434\u0441\u044c\u043a\u0438\u0439 \u0440\u0430\u0439\u043e\u043d":"Vyshhorod district","\u041e\u0431\u0443\u0445\u0456\u0432\u0441\u044c\u043a\u0438\u0439 \u0440\u0430\u0439\u043e\u043d":"Obukhiv district","\u0424\u0430\u0441\u0442\u0456\u0432\u0441\u044c\u043a\u0438\u0439 \u0440\u0430\u0439\u043e\u043d":"Fastiv district","\u0414\u0440\u043e\u0433\u043e\u0431\u0438\u0446\u044c\u043a\u0438\u0439 \u0440\u0430\u0439\u043e\u043d":"Drohobych district","\u0417\u043e\u043b\u043e\u0447\u0456\u0432\u0441\u044c\u043a\u0438\u0439 \u0440\u0430\u0439\u043e\u043d":"Zolochiv district","\u041b\u044c\u0432\u0456\u0432\u0441\u044c\u043a\u0438\u0439 \u0440\u0430\u0439\u043e\u043d":"Lviv district","\u0421\u0430\u043c\u0431\u0456\u0440\u0441\u044c\u043a\u0438\u0439 \u0440\u0430\u0439\u043e\u043d":"Sambir district","\u0421\u0442\u0440\u0438\u0439\u0441\u044c\u043a\u0438\u0439 \u0440\u0430\u0439\u043e\u043d":"Stryi district","\u0428\u0435\u043f\u0442\u0438\u0446\u044c\u043a\u0438\u0439 \u0440\u0430\u0439\u043e\u043d":"Sheptytskyi district","\u042f\u0432\u043e\u0440\u0456\u0432\u0441\u044c\u043a\u0438\u0439 \u0440\u0430\u0439\u043e\u043d":"Yavoriv district","\u043c. \u041a\u0438\u0457\u0432":"Kyiv city"}, english = s => NAMES[s]||String(s).replace(/^\u0414\u043e\u0441\u043b\u0456\u0434\u043d\u0438\u0439/,"Test").replace("\u0434\u043e\u0441\u043b\u0456\u0434\u043d\u0438\u0439","test").replace("\u043f\u0430\u043a\u0435\u0442","batch");
  const DEG = Math.PI/180;
  const cache = new Map();
  let alerts=null, boundaries=null, day=null, observer=null, minute=585, threshold=10, selectedSat=null, placeName="Kyiv", playing=false, timer=null, passes=[], queryVersion=0, dateTimer=null, coordinateTimer=null;

  // Older data files carry only the catalogue name; the updater adds a readable label.
  const satLabel=sat=>english(sat.label||sat.name||`No. ${sat.id}`);
  const satCount=n=>`${n} ${plural(n,"satellite","satellites","satellites")}`;
  function kyivNow(){
    const parts=Object.fromEntries(new Intl.DateTimeFormat("en-GB",{timeZone:KYIV,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false}).formatToParts(new Date()).map(x=>[x.type,x.value]));
    return {date:`${parts.year}-${parts.month}-${parts.day}`,time:`${parts.hour==="24"?"00":parts.hour}:${parts.minute}`};
  }
  function dateAt(offset){
    const value=new Date(Date.parse(FIRST+"T00:00:00Z")+offset*86400000);
    return value.toISOString().slice(0,10);
  }
  function syncDate(){
    const date=dateAt(Number($("date-scrub").value));
    $("date").value=date;
    $("date-label").textContent=fmtDate.format(new Date(date+"T12:00:00Z"));
    $("daily-json").href=`../../rassvet/data/${date}.json`;
  }
  function showDataWindow(){
    $("date-scrub").max=String(Math.round((Date.parse(LAST)-Date.parse(FIRST))/86400000));
    $("date-first").textContent=fmtShortDate.format(new Date(FIRST+"T12:00:00Z"));
    $("date-last").textContent=fmtShortDate.format(new Date(LAST+"T12:00:00Z"));
    $("header-range").textContent=`${fmtDate.format(new Date(FIRST+"T12:00:00Z"))} — ${fmtDate.format(new Date(LAST+"T12:00:00Z"))}`;
  }
  function inRing(x,y,ring){
    let inside=false;
    for(let i=0,j=ring.length-1;i<ring.length;j=i++){
      const a=ring[i],b=ring[j];
      if(((a[1]>y)!==(b[1]>y))&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])inside=!inside;
    }
    return inside;
  }
  function inGeometry(lon,lat,geometry){
    const polygons=geometry.type==="Polygon"?[geometry.coordinates]:geometry.coordinates;
    return polygons.some(polygon=>inRing(lon,lat,polygon[0])&&!polygon.slice(1).some(hole=>inRing(lon,lat,hole)));
  }
  function refreshRegion(){
    const lat=Number($("lat").value),lon=Number($("lon").value);
    const match=$("lat").value&&$("lon").value&&Number.isFinite(lat)&&Number.isFinite(lon)&&
      lat>=-90&&lat<=90&&lon>=-180&&lon<=180?
      boundaries?.features.find(f=>f.properties.uid==="31"&&inGeometry(lon,lat,f.geometry))||
      boundaries?.features.find(f=>inGeometry(lon,lat,f.geometry)):null;
    $("region").value=match?.properties.uid||"";
    $("region-label").textContent=match?english(match.properties.name):"History unavailable";
    $("region-help").textContent=match?"Set by the coordinates":"No alert history loaded for this point";
    document.querySelector(".region-result").classList.toggle("unavailable",!match);
    return match;
  }

  function kyivLocalToUtc(date,time){
    const [y,m,d]=date.split("-").map(Number),[h,min]=time.split(":").map(Number);
    if(!Number.isInteger(y)||!Number.isInteger(m)||!Number.isInteger(d)||!Number.isInteger(h)||!Number.isInteger(min))return null;
    const candidates=[];
    for(const offset of [120,180]){
      const utc=Date.UTC(y,m-1,d,h,min)-offset*60000;
      const parts=new Intl.DateTimeFormat("en-GB",{timeZone:KYIV,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false}).formatToParts(new Date(utc));
      const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));
      if(Number(p.year)===y&&Number(p.month)===m&&Number(p.day)===d&&Number(p.hour)===h&&Number(p.minute)===min)candidates.push(utc);
    }
    return candidates.length?Math.min(...candidates):null;
  }

  function makeObserver(lat,lon){
    const a=6378.137,e2=6.69437999014e-3,phi=lat*DEG,lam=lon*DEG;
    const sLat=Math.sin(phi),cLat=Math.cos(phi),sLon=Math.sin(lam),cLon=Math.cos(lam);
    const N=a/Math.sqrt(1-e2*sLat*sLat);
    return {sLat,cLat,sLon,cLon,x:N*cLat*cLon,y:N*cLat*sLon,z:N*(1-e2)*sLat};
  }

  function decode(payload){
    const binary=atob(payload.ecefB64),bytes=Uint8Array.from(binary,c=>c.charCodeAt(0)),view=new DataView(bytes.buffer);
    let offset=0;
    for(const sat of payload.satellites){
      const xyz=new Int32Array(payload.sampleCount*3);
      for(let k=0;k<3;k++){xyz[k]=view.getInt32(offset,true);offset+=4;}
      for(let i=1;i<payload.sampleCount;i++)for(let k=0;k<3;k++){
        xyz[i*3+k]=xyz[(i-1)*3+k]+view.getInt16(offset,true);offset+=2;
      }
      sat.xyz=xyz;
    }
    if(offset!==bytes.length)throw Error("Incomplete orbital position file");
    payload.startMs=Date.parse(payload.startUtc);payload.endMs=Date.parse(payload.endUtc);
    return payload;
  }

  async function loadDay(date){
    if(cache.has(date))return cache.get(date);
    const response=await fetch(`../../rassvet/data/${date}.json`,{cache:"no-store"});
    if(!response.ok)throw Error(`No data for ${date}`);
    const value=decode(await response.json());cache.set(date,value);return value;
  }

  function look(sat,atMinute){
    const i=atMinute*3,v=sat.xyz;
    const dx=v[i]/day.unitsPerKm-observer.x,dy=v[i+1]/day.unitsPerKm-observer.y,dz=v[i+2]/day.unitsPerKm-observer.z;
    const east=-observer.sLon*dx+observer.cLon*dy;
    const north=-observer.sLat*observer.cLon*dx-observer.sLat*observer.sLon*dy+observer.cLat*dz;
    const up=observer.cLat*observer.cLon*dx+observer.cLat*observer.sLon*dy+observer.sLat*dz;
    const range=Math.hypot(east,north,up);
    return {az:(Math.atan2(east,north)/DEG+360)%360,el:Math.asin(up/range)/DEG,range};
  }

  function makeSegment(track,start,end,low,high,className,title){
    const s=Math.max(low,Math.min(high,start)),e=Math.max(low,Math.min(high,end));
    if(e<=s)return;
    const segment=document.createElement("span");segment.className="segment "+className;
    segment.style.left=`${100*(s-low)/(high-low)}%`;
    segment.style.width=`${100*(e-s)/(high-low)}%`;
    segment.title=title;track.appendChild(segment);
  }

  function dayAlerts(){
    const uid=$("region").value;
    return alerts.alerts.filter(a=>a.uid===uid&&Date.parse(a.startedAt)<day.endMs&&(a.finishedAt?Date.parse(a.finishedAt):Infinity)>day.startMs);
  }

  function renderTimeline(){
    const coverage=$("coverage-track"),alarm=$("alert-track");
    coverage.replaceChildren();alarm.replaceChildren();
    let start=null,total=0,spans=0;
    for(let i=0;i<day.sampleCount-1;i++){
      const covered=day.satellites.some(s=>look(s,i).el>=threshold);
      if(covered){total++;if(start===null)start=i;}
      if(!covered&&start!==null){makeSegment(coverage,start,i,0,day.sampleCount-1,"",`Pass: ${start}–${i} min`);spans++;start=null;}
    }
    if(start!==null){makeSegment(coverage,start,day.sampleCount-1,0,day.sampleCount-1,"","Pass until the end of the day");spans++;}
    $("coverage-total").textContent=`${total} min · ${spans} ${plural(spans,"interval","intervals","intervals")}`;
    passes=[];
    for(const sat of day.satellites){
      let rise=null,peak=0,maxEl=-90;
      for(let i=0;i<day.sampleCount-1;i++){
        const el=look(sat,i).el;
        if(el>=threshold){if(rise===null){rise=i;peak=i;maxEl=el;}if(el>maxEl){peak=i;maxEl=el;}}
        else if(rise!==null){passes.push({sat,rise,peak,end:i,maxEl});rise=null;}
      }
      if(rise!==null)passes.push({sat,rise,peak,end:day.sampleCount-1,maxEl});
    }
    const region=dayAlerts();
    for(const a of region){
      const segments=a.levelHistory?.length?a.levelHistory:[{level:a.level,startedAt:a.startedAt,finishedAt:a.finishedAt}];
      for(const segment of segments){
        makeSegment(alarm,Date.parse(segment.startedAt),segment.finishedAt?Date.parse(segment.finishedAt):day.endMs,
          day.startMs,day.endMs,segment.level==="red"?"red":"yellow",`${a.id} · ${segment.level||"alert"}`);
      }
    }
    $("alert-total").textContent=$("region").value?`${region.length} ${plural(region.length,"record","records","records")}`:"No data";
    const cursor1=document.createElement("span"),cursor2=document.createElement("span");
    cursor1.className=cursor2.className="cursor";coverage.appendChild(cursor1);alarm.appendChild(cursor2);
    moveCursor();
  }

  function moveCursor(){
    const pct=100*minute/(day.sampleCount-1);
    for(const cursor of document.querySelectorAll(".track .cursor"))cursor.style.left=`${pct}%`;
  }

  function skyPosition(pos){const r=168*(90-pos.el)/90,a=pos.az*DEG;return [220+r*Math.sin(a),220-r*Math.cos(a)];}
  function svgEl(name,attributes){const el=document.createElementNS("http://www.w3.org/2000/svg",name);for(const [key,value] of Object.entries(attributes))el.setAttribute(key,String(value));return el;}

  function renderSky(visible){
    const group=$("sky-marks");group.replaceChildren();
    for(const row of visible){
      const [x,y]=skyPosition(row.pos);
      const mark=svgEl("circle",{cx:x.toFixed(1),cy:y.toFixed(1),r:row.sat.id===selectedSat?9:7,
        class:`sat-dot${row.sat.id===selectedSat?" selected":""}`,tabindex:"0",role:"button",
        "aria-label":`${satLabel(row.sat)}, elevation ${row.pos.el.toFixed(1)} degrees, azimuth ${row.pos.az.toFixed(1)} degrees`});
      const choose=()=>{selectedSat=row.sat.id;render();};
      mark.addEventListener("click",choose);
      mark.addEventListener("keydown",event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();choose();}});
      group.appendChild(mark);
    }
  }

  function renderSatList(visible){
    const list=$("sat-list");list.replaceChildren();
    if(!visible.length){const p=document.createElement("p");p.className="sat-empty";p.textContent="No satellites above the horizon in this GP snapshot.";list.appendChild(p);return;}
    for(const row of visible.slice(0,18)){
      const b=document.createElement("button");b.type="button";b.className=`sat-row${row.sat.id===selectedSat?" selected":""}`;
      for(const value of [satLabel(row.sat),`${row.pos.el.toFixed(1)}° el.`,`${row.pos.az.toFixed(0)}° az.`,`${Math.round(row.pos.range)} km`]){
        const span=document.createElement("span");span.textContent=value;b.appendChild(span);
      }
      b.title=`NORAD ${row.sat.id}${row.sat.launchLabel?` · ${english(row.sat.launchLabel)}`:""}`;
      b.addEventListener("click",()=>{selectedSat=row.sat.id;render();});list.appendChild(b);
    }
  }

  function renderPasses(){
    const list=$("pass-list");list.replaceChildren();
    const nearest=[...passes].sort((a,b)=>{
      const da=minute<a.rise?a.rise-minute:minute>a.end?minute-a.end:0;
      const db=minute<b.rise?b.rise-minute:minute>b.end?minute-b.end:0;
      return da-db||Math.abs(a.peak-minute)-Math.abs(b.peak-minute)||a.sat.id-b.sat.id;
    }).slice(0,6).sort((a,b)=>a.rise-b.rise||a.sat.id-b.sat.id);
    if(!nearest.length){const p=document.createElement("p");p.className="sat-empty";p.textContent="No passes above the threshold on this day.";list.appendChild(p);return;}
    for(const pass of nearest){
      // The six closest passes in time, listed in time order and marked past / now / ahead.
      const state=pass.end<minute?"past":pass.rise<=minute?"now":"ahead";
      const row=document.createElement("button");row.className=`pass-row ${state}`;row.type="button";
      const clock=index=>fmtClock.format(new Date(day.startMs+index*day.stepSeconds*1000));
      for(const value of [satLabel(pass.sat),`${clock(pass.rise)}–${clock(pass.end)}`,`${pass.maxEl.toFixed(0)}° peak`,state==="past"?"past":state==="now"?"now":"later"]){
        const span=document.createElement("span");span.textContent=value;row.appendChild(span);
      }
      row.title=`NORAD ${pass.sat.id} · pass ${clock(pass.rise)}–${clock(pass.end)}. Click to jump to the peak.`;
      row.addEventListener("click",()=>{stop();minute=pass.peak;selectedSat=pass.sat.id;render();});
      list.appendChild(row);
    }
  }

  function exportPassesCsv(){
    if(!day)return;
    const at=index=>new Date(day.startMs+index*day.stepSeconds*1000).toISOString();
    const cell=value=>`"${String(value??"").replaceAll('"','""')}"`;
    const columns=["norad_id","name","rise_utc","peak_utc","end_utc","peak_elevation_deg",
      "peak_azimuth_deg","peak_range_km","latitude_deg","longitude_deg","threshold_deg",
      "gp_epoch_utc","gp_age_hours_at_peak","model_status"];
    const lat=Number($("lat").value),lon=Number($("lon").value);
    const rows=passes.map(pass=>{
      const peak=look(pass.sat,pass.peak),peakUtc=at(pass.peak);
      return [pass.sat.id,pass.sat.name,at(pass.rise),peakUtc,at(pass.end),pass.maxEl.toFixed(2),
        peak.az.toFixed(2),peak.range.toFixed(1),lat.toFixed(6),lon.toFixed(6),threshold,
        pass.sat.epoch,(Math.abs(Date.parse(peakUtc)-Date.parse(pass.sat.epoch))/3600000).toFixed(1),day.modelStatus];
    });
    const csv="\uFEFF"+[columns.join(","),...rows.map(row=>row.map(cell).join(","))].join("\r\n")+"\r\n";
    const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
    const link=document.createElement("a");link.href=url;link.download=`rassvet-passes-${day.date}.csv`;
    document.body.appendChild(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
  }

  function render(){
    if(!day||!alerts)return;
    minute=Math.max(0,Math.min(day.sampleCount-2,minute));
    const timeMs=day.startMs+minute*day.stepSeconds*1000;
    const visible=day.satellites.map(sat=>({sat,pos:look(sat,minute)})).filter(row=>row.pos.el>=0)
      .sort((a,b)=>b.pos.el-a.pos.el);
    const count=visible.filter(row=>row.pos.el>=threshold).length;
    if(selectedSat!==null&&!visible.some(row=>row.sat.id===selectedSat))selectedSat=null;
    if(selectedSat===null&&visible.length)selectedSat=visible[0].sat.id;
    const maxAge=Math.max(0,...day.satellites.map(s=>Math.abs(timeMs-Date.parse(s.epoch))/3600000));
    $("result-heading").textContent=`${placeName} · ${fmtDateTime.format(new Date(timeMs))}`;
    $("count").textContent=String(count);
    $("count-note").textContent=`threshold ${threshold}° · calculated, not received`;
    $("highest").textContent=visible.length?`${visible[0].pos.el.toFixed(1)}°`:`< 0°`;
    const status=day.modelStatus;
    $("quality").textContent=status==="forecast"?`Forecast · GP up to ${maxAge.toFixed(0)} h`:status==="historical"?`Archived GP · up to ${maxAge.toFixed(0)} h`:`Current GP · up to ${maxAge.toFixed(0)} h`;
    $("quality").classList.toggle("old",status==="forecast"||maxAge>24);
    const fetchedGp=Date.parse(dataManifest.forecastSource);
    const source=status==="historical"?"CelesTrak archive":`CelesTrak data from ${Number.isFinite(fetchedGp)?fmtDateTime.format(new Date(fetchedGp)):dataManifest.forecastSource}`;
    $("provenance").textContent=`${source} · ${satCount(day.satellites.length)} · ${status==="forecast"?"approximate position; accuracy drops with time":"position calculated from orbital elements"}`;
    const region=alerts.regions.find(r=>r.uid===$("region").value);
    const sourceLabel=!region?null:region.uid==="31"?"kyiv_city":region.oblast==="\u041a\u0438\u0457\u0432\u0441\u044c\u043a\u0430 \u043e\u0431\u043b\u0430\u0441\u0442\u044c"?"kyiv_oblast":"lviv_oblast";
    const fetched=Date.parse(alerts.sources.find(s=>s.label===sourceLabel)?.fetchedUtc||0);
    // A snapshot that ends before the selected day says so up top, not only in the alert card.
    const newestAlerts=Math.max(0,...alerts.sources.map(s=>Date.parse(s.fetchedUtc)||0));
    // Future days are never covered, so "stale" means older than a day AND short of the selected day.
    const alertsStale=newestAlerts<Math.min(day.endMs,Date.now()-86400000);
    $("alerts-chip").hidden=!alertsStale;
    if(alertsStale)$("alerts-chip").textContent=newestAlerts?`Alerts: snapshot up to ${fmtShortDate.format(new Date(newestAlerts))}`:"Alerts: no data";
    const current=dayAlerts().filter(a=>Date.parse(a.startedAt)<=timeMs&&(a.finishedAt?Date.parse(a.finishedAt):fetched)>timeMs);
    if(!region){$("alert-short").textContent="No data";$("alert-detail").textContent="district outside the loaded history";}
    else if(timeMs>fetched){$("alert-short").textContent="Not updated yet";$("alert-detail").textContent=`alert snapshot up to ${fmtDateTime.format(new Date(fetched))}`;}
    else if(current.length){$("alert-short").textContent="Alert active";$("alert-detail").textContent=english(region?.title||"selected district");}
    else{$("alert-short").textContent="No record";$("alert-detail").textContent=english(region?.title||"selected district");}
    if(!region){$("alert-explanation").textContent="No alert history is loaded for this point. Satellite passes are calculated, but comparison with alerts is unavailable.";}
    else if(timeMs>fetched){$("alert-explanation").textContent=status==="forecast"?"Future alerts are unknown. A satellite forecast several days ahead from one GP snapshot is approximate; the exact pass time may change.":"Alert history for this time is not loaded yet. This does not mean there was no alert or strike.";}
    else if(current.length){
      const threats=[...new Set(current.flatMap(a=>a.threats))];
      const info=threats.length?`For the whole interval the API lists: ${threats.map(x=>THREAT_NAMES[x]||x).join(", ")}.`:
        "These records do not state the threat type.";
      $("alert-explanation").textContent=`There is an alert record at this time. ${info} Being close in time to a satellite pass does not prove a link between them.`;
    }else{$("alert-explanation").textContent="";}
    $("alert-explanation").hidden=!$("alert-explanation").textContent;
    $("visible-count").textContent=`${visible.length} of ${day.satellites.length}`;
    const launches=new Set(day.satellites.map(s=>s.launch).filter(Boolean)).size;
    $("scene-live-label").textContent=launches?`${satCount(day.satellites.length)} · ${launches} ${plural(launches,"launch","launches","launches")}`:`RASSVET · ${day.satellites.length} GP`;
    $("scrub").value=String(minute);
    const parts=Object.fromEntries(clockParts.formatToParts(new Date(timeMs)).map(x=>[x.type,x.value]));
    $("time").value=`${parts.hour}:${parts.minute}`;
    $("time-label").textContent=fmtClock.format(new Date(timeMs));
    moveCursor();renderSky(visible);renderSatList(visible);renderPasses();
    window.RassvetScene?.update({visible,minute,day,selectedSat,threshold,look});
    const selected=visible.find(row=>row.sat.id===selectedSat);
    $("sat-detail").textContent=selected?
      `${satLabel(selected.sat)}${selected.sat.launchLabel&&!satLabel(selected.sat).startsWith("Test")?` (${english(selected.sat.launchLabel)})`:""} · NORAD ${selected.sat.id} · azimuth ${selected.pos.az.toFixed(1)}° · elevation ${selected.pos.el.toFixed(1)}° · range ${Math.round(selected.pos.range)} km · GP ${fmtDateTime.format(new Date(selected.sat.epoch))}`:
      "Select a satellite on the map or in the list.";
  }

  function error(message){$("form-error").hidden=!message;$("form-error").textContent=message||"";}
  function stop(){playing=false;clearInterval(timer);timer=null;$("play").textContent="Play";}
  async function applyQuery(){
    const version=++queryVersion;
    stop();error("");
    const date=$("date").value,time=$("time").value,lat=Number($("lat").value),lon=Number($("lon").value);
    if(date<FIRST||date>LAST||!time||!$("lat").value||!$("lon").value||!Number.isFinite(lat)||!Number.isFinite(lon)||lat < -90||lat > 90||lon < -180||lon > 180){
      error("Check the date, Kyiv time and coordinates within −90…90° / −180…180°.");return;
    }
    const timeMs=kyivLocalToUtc(date,time);
    if(timeMs===null){error("This local time does not exist because of the clock change.");return;}
    try{
      const loaded=await loadDay(date);
      if(version!==queryVersion)return;
      day=loaded;observer=makeObserver(lat,lon);threshold=Number($("threshold").value);
      refreshRegion();
      window.RassvetScene?.setLocation(lat,lon);
      minute=Math.round((timeMs-day.startMs)/(day.stepSeconds*1000));
      if(minute<0||minute>=day.sampleCount-1)throw Error("Time is outside the selected day");
      $("scrub").max=String(day.sampleCount-2);
      renderTimeline();render();
    }catch(e){if(version===queryVersion)error(e.message||"Could not load the data");}
  }

  async function init(){
    try{
      const manifestResponse=await fetch("../../rassvet/data/manifest.json",{cache:"no-store"});
      if(!manifestResponse.ok)throw Error("The data window description is missing");
      dataManifest=await manifestResponse.json();
      FIRST=dataManifest.firstDate;LAST=dataManifest.lastDate;
      showDataWindow();
      // Open on the current Kyiv date and time; the hidden field's 09:45 is only a fallback
      // for a day outside the data window. Before this the first screen said "09:45" all day.
      const opening=kyivNow();
      const openDate=opening.date>=FIRST&&opening.date<=LAST?opening.date:dataManifest.anchorDate;
      if(openDate===opening.date)$("time").value=opening.time;
      $("date-scrub").value=String(Math.round((Date.parse(openDate)-Date.parse(FIRST))/86400000));
      syncDate();
      const [alertsResponse,boundaryResponse]=await Promise.all([fetch("../../rassvet/data/alerts.json",{cache:"no-store"}),fetch("../../rassvet/data/alert-boundaries.geojson")]);
      if(!alertsResponse.ok)throw Error("The alert history file is missing");
      if(!boundaryResponse.ok)throw Error("District boundaries are missing");
      alerts=await alertsResponse.json();boundaries=await boundaryResponse.json();
      refreshRegion();
      for(const id of ["lat","lon"]){
        $(id).addEventListener("input",()=>{
          placeName="My point";refreshRegion();clearTimeout(coordinateTimer);
          const lat=Number($("lat").value),lon=Number($("lon").value);
          if($("lat").value&&$("lon").value&&Number.isFinite(lat)&&Number.isFinite(lon)&&
             lat>=-90&&lat<=90&&lon>=-180&&lon<=180){
            coordinateTimer=setTimeout(applyQuery,500);
          }
        });
        $(id).addEventListener("keydown",event=>{
          if(event.key==="Enter"){event.preventDefault();clearTimeout(coordinateTimer);applyQuery();}
        });
      }
      $("date-scrub").addEventListener("input",()=>{
        syncDate();clearTimeout(dateTimer);dateTimer=setTimeout(applyQuery,160);
      });
      $("show").addEventListener("click",()=>{clearTimeout(coordinateTimer);applyQuery();});
      $("export-passes").addEventListener("click",exportPassesCsv);
      $("locate").addEventListener("click",()=>{
        const status=$("location-status"),button=$("locate");
        status.hidden=false;
        if(!navigator.geolocation){status.textContent="Geolocation is not available in this browser.";return;}
        button.disabled=true;status.textContent="Waiting for location permission…";
        navigator.geolocation.getCurrentPosition(position=>{
          button.disabled=false;
          $("lat").value=position.coords.latitude.toFixed(6);
          $("lon").value=position.coords.longitude.toFixed(6);
          placeName="My point";refreshRegion();clearTimeout(coordinateTimer);
          status.textContent=`Location found · accurate to about ${Math.round(position.coords.accuracy)} m.`;
          applyQuery();
        },failure=>{
          button.disabled=false;
          status.textContent=failure.code===1?"Location access was not granted. You can enter coordinates by hand.":
            "Could not determine the location. Enter coordinates by hand.";
        },{enableHighAccuracy:true,timeout:12000,maximumAge:60000});
      });
      document.addEventListener("rassvet-satellite-select",event=>{
        selectedSat=event.detail.id;
        render();
      });
      $("threshold").addEventListener("change",()=>{threshold=Number($("threshold").value);if(day){renderTimeline();render();}});
      $("scrub").addEventListener("input",()=>{stop();minute=Number($("scrub").value);render();});
      $("prev").addEventListener("click",()=>{stop();minute-=10;render();});
      $("next").addEventListener("click",()=>{stop();minute+=10;render();});
      $("now").addEventListener("click",()=>{
        stop();clearTimeout(dateTimer);
        const now=kyivNow();
        if(now.date<FIRST||now.date>LAST){error("Data for the current date is not loaded yet.");return;}
        $("date-scrub").value=String(Math.round((Date.parse(now.date)-Date.parse(FIRST))/86400000));
        syncDate();$("time").value=now.time;applyQuery();
      });
      $("play").addEventListener("click",()=>{
        if(!day)return;
        if(playing){stop();return;}playing=true;$("play").textContent="Pause";
        timer=setInterval(()=>{minute+=2;if(minute>=day.sampleCount-1){minute=day.sampleCount-2;stop();}render();},130);
      });
      applyQuery();
      setInterval(async()=>{
        try{
          const response=await fetch("../../rassvet/data/manifest.json",{cache:"no-store"});
          if(!response.ok)return;
          const next=await response.json();
          if(next.generatedUtc===dataManifest.generatedUtc)return;
          const alertsResponse=await fetch("../../rassvet/data/alerts.json",{cache:"no-store"});
          if(!alertsResponse.ok)return;
          const selected=$("date").value;
          alerts=await alertsResponse.json();dataManifest=next;cache.clear();
          FIRST=next.firstDate;LAST=next.lastDate;showDataWindow();
          const date=selected>=FIRST&&selected<=LAST?selected:next.anchorDate;
          $("date-scrub").value=String(Math.round((Date.parse(date)-Date.parse(FIRST))/86400000));
          syncDate();applyQuery();
        }catch(_){/* Keep the last valid snapshot until the next scheduled check. */}
      },15*60*1000);
    }catch(e){error(e.message||"Could not load the page");}
  }
  init();
})();
