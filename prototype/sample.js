// Fixed local time makes the same review scenarios available at any hour.
const today = '2026-12-16', now = '08:36', ns = 'Novi Sad', bg = 'Belgrade';
const lines = [
  // Shortened, selected stops for the review. Not a timetable or full catalog.
  ['3A',ns,'Bus','Petrovaradin','Detelinara',['Petrovaradin','Preradovićeva – Šenoina','Beogradska – Vladimira Nazora','Dunavski park','Pothodnik','Pozorišni trg','Rumenačka – Dom zdravlja','Detelinara']],
  ['4B',ns,'Bus','Železnička stanica','Liman IV',['Železnička stanica','Jevrejska','Pothodnik','Urbis','Narodnog fronta','Liman IV']],
  ['2A',ns,'Bus','Centar','Novo naselje',['Centar','Futoška','Jodna banja','Bolnica','Satelitska pijaca','Novo naselje']],
  ['8A',ns,'Bus','Štrand','Novo naselje',['Štrand','Urbis','Pothodnik','Šafarikova','Sajam','Janka Čmelika','Novo naselje']],
  ['3B',ns,'Bus','Detelinara','Petrovaradin',['Detelinara','Rumenačka','Sajam','Šafarikova','Pothodnik','Petrovaradin']],
  ['2B',ns,'Bus','Novo naselje','Centar',['Novo naselje','Garaža','Futoška','Pozorišni trg','Centar']],
  ['13',bg,'Tram','Banovo brdo','Blok 45',['Banovo brdo','Hipodrom','Blok 70','Blok 45']],
  ['95',bg,'Bus','Borča 3','Blok 45',['Borča 3','Zeleni venac','Sava centar','Blok 45']],
  ['BG:1',bg,'BG Voz','Batajnica','Ovča',['Batajnica','Zemun','Tošin bunar','Beograd centar','Vukov spomenik','Ovča']]
].map(([line,city,mode,from,to,stops],id)=>({line,city,mode,from,to,stops,id}));
const vehicles = {'1124':'Solaris Urbino 12','1014':'Mercedes-Benz Citaro','1068':'BMC Procity','1506':'CAF Urbos 3','3006':'Solaris Urbino 18'};
function examples(){
  return [
    [16,0,'08:18','','1124','open'],
    [15,1,'17:42','18:06','1014'],
    [15,2,'14:10','14:28','1068'],
    [15,0,'08:05','08:34','1124'],
    [14,3,'18:25','18:56','1088'],
    [14,4,'16:10','','1122','sighting'],
    [14,0,'07:50','08:17','1124'],
    [13,6,'14:25','15:06','1506'],
    [12,7,'16:17','16:52','3006'],
    [12,8,'11:04','11:31','','ride','Zemun','Vukov spomenik'],
    [11,1,'19:40','19:59','1014'],
    [11,2,'15:39','15:59','1068'],
    [11,4,'12:30','13:02','1124'],
    [11,0,'08:00','08:32','1124'],
    [10,1,'17:33','17:58','1017'],
    [10,0,'07:46','08:11','1122'],
    [9,3,'10:20','10:40','1088'],
    [8,0,'07:10','07:34','1124'],
    [7,5,'23:55','00:10','1068','overnight'],
    // Additional travel days for the all-time comparisons.
    ...['2025-12-29','2026-03-04','2026-06-16','2026-08-12','2026-08-13',
      '2026-09-04','2026-09-08','2026-09-09','2026-10-06','2026-10-08',
      '2026-10-09','2026-10-13','2026-10-26','2026-11-02','2026-11-03',
      '2026-11-06','2026-11-09','2026-11-10','2026-11-16','2026-11-17',
      '2026-11-18','2026-11-20','2026-11-24','2026-11-26'].flatMap((date,i)=>{
        if(i%7===0)return [[date,6,'11:25','11:58','1506'],[date,7,'15:10','15:47','3006']];
        return [i%3?[date,0,'08:12',i%5?'08:39':'','1124']:[date,2,'07:33','07:55','1068'],
          i%2?[date,4,'17:25','17:55','1014']:[date,1,'16:08','16:31','1017']];
      })
  ].map(([day,index,start,end,bus,flag,from,to],id)=>{
    const route=lines[index];
    return {id:id+1, date:typeof day==='string'?day:today.slice(0,8)+String(day).padStart(2,'0'),line:route.line,city:route.city,mode:route.mode,
      start,end,bus,size:bus==='3006'?'Double':vehicles[bus]&&route.mode==='Bus'?'Single':'Unknown',model:vehicles[bus]||'',from:from||route.from,to:end ? to||route.to : '',
      kind:flag==='sighting'?'Sighting':'Ride',overnight:flag==='overnight',open:flag==='open'};
  });
}
