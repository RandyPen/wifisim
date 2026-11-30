import {defaultScene,type Point,type Scene,type Wall,type Material} from './radio';

const wall=(x1:number,y1:number,x2:number,y2:number,material:Material):Wall=>({a:{x:x1,y:y1},b:{x:x2,y:y2},material});
const door=(x1:number,y1:number,x2:number,y2:number,material:'wood'|'glass'|'metal'='wood',open=false):Wall=>({
  ...wall(x1,y1,x2,y2,'door'),door:{material,open,height:2.05,lintel:'brick'}
});
const room=(name:string,x:number,y:number,w:number,h:number)=>({name,x,y,w,h});
type Example={name:string,scene:Scene,main:Point,relay:Point,probe:Point};
export const examples:Record<string,Example>={
  apartment:{name:'普通公寓 · 单层',scene:defaultScene,main:{x:2.7,y:2.1},relay:{x:5.5,y:5.7},probe:{x:9.1,y:2.2}},
  studio:{name:'开放式套房 · 单层',main:{x:1.2,y:3.2},relay:{x:4.5,y:2.6},probe:{x:6.5,y:1.3},scene:{
    width:8,depth:5.7,height:2.65,notes:[],
    rooms:[room('起居区',0,0,5,5.7),room('睡眠区',5,0,3,3.6),room('卫浴',5,3.6,3,2.1)],
    walls:[wall(5,3.6,5,4.15,'brick'),door(5,4.15,5,5.1),wall(5,5.1,5,5.7,'brick'),wall(5,3.6,8,3.6,'brick')]
  }},
  corridor:{name:'狭长老公寓 · 单层',main:{x:2.5,y:3.4},relay:{x:8.5,y:4.9},probe:{x:15,y:2.9},scene:{
    width:17,depth:6,height:2.8,notes:[],
    rooms:[room('客厅',0,0,5.5,4.2),room('餐厅',5.5,0,3.3,4.2),room('书房',8.8,0,3.7,4.2),room('卧室',12.5,0,4.5,4.2),room('走廊',0,4.2,17,1.8)],
    walls:[wall(5.5,0,5.5,4.2,'brick'),wall(8.8,0,8.8,4.2,'brick'),wall(12.5,0,12.5,4.2,'concrete'),wall(0,4.2,2,4.2,'brick'),door(2,4.2,3.2,4.2,'wood',true),wall(3.2,4.2,7.1,4.2,'brick'),door(7.1,4.2,8.1,4.2,'wood',true),wall(8.1,4.2,10.3,4.2,'brick'),door(10.3,4.2,11.3,4.2),wall(11.3,4.2,14.3,4.2,'brick'),door(14.3,4.2,15.3,4.2,'metal'),wall(15.3,4.2,17,4.2,'brick')]
  }},
  loft:{name:'挑空 Loft · 夹层',main:{x:1.9,y:2},relay:{x:5.5,y:5.3,level:1},probe:{x:6.8,y:2},scene:{
    width:9,depth:7,height:2.65,notes:['夹层只覆盖住宅后部。楼梯口用于示意，上下楼时请实测回程。'],
    rooms:[room('挑空客厅',0,0,4.2,7),room('餐厨',4.2,0,4.8,3.8),room('玄关',4.2,3.8,4.8,3.2)],
    walls:[door(6,3.8,7,3.8,'glass'),wall(7,3.8,9,3.8,'light')],
    upperFloors:[{name:'夹层',height:2.35,slab:'wood',openings:[{x:4.2,y:4.25,w:1.1,h:2.2}],
      rooms:[room('夹层书房',5.3,4.25,3.7,2.75),room('夹层卧室',4.2,0,4.8,4.25),room('楼梯平台',4.2,6.45,1.1,.55)],
      walls:[door(5.4,4.25,6.5,4.25),wall(6.5,4.25,9,4.25,'light')]}]
  }},
  duplex:{name:'混凝土复式 · 两层',main:{x:2.3,y:2.2},relay:{x:5.1,y:5.95,level:1},probe:{x:8,y:2.6},scene:{
    width:11,depth:8,height:2.9,notes:['楼板采用混凝土参数。若楼梯口仍无稳定信号，优先评估预留网口。'],
    rooms:[room('客厅',0,0,6.4,5.5),room('餐厨',6.4,0,4.6,5.5),room('玄关与楼梯',0,5.5,11,2.5)],
    walls:[wall(6.4,0,6.4,3.8,'brick'),door(6.4,3.8,6.4,4.8,'glass',true),door(6.3,5.5,7.3,5.5),wall(7.3,5.5,11,5.5,'brick')],
    upperFloors:[{name:'2 楼',height:2.7,slab:'concrete',openings:[{x:2.7,y:5.5,w:2,h:2.5}],
      rooms:[room('主卧',0,0,5.2,5.5),room('次卧',5.2,0,5.8,5.5),room('过道',4.7,5.5,6.3,2.5),room('平台',0,5.5,2.7,2.5)],
      walls:[wall(5.2,0,5.2,5.5,'brick'),wall(0,5.5,4.4,5.5,'concrete'),door(5.2,5.5,6.2,5.5,'wood'),wall(6.2,5.5,11,5.5,'brick')]}]
  }}
};
