import {t} from './i18n';
import {defaultScene,type Point,type Scene,type Wall,type Material,type Furnishing,type FurnishingKind,type Window} from './radio';
import type {Candidate} from './placement';

const wall=(x1:number,y1:number,x2:number,y2:number,material:Material):Wall=>({a:{x:x1,y:y1},b:{x:x2,y:y2},material});
const door=(x1:number,y1:number,x2:number,y2:number,material:'wood'|'glass'|'metal'='wood',open=false):Wall=>({
  ...wall(x1,y1,x2,y2,'door'),door:{material,open,height:2.05,lintel:'brick'}
});
const room=(name:string,x:number,y:number,w:number,h:number)=>({name,x,y,w,h});
const furnish=(kind:FurnishingKind,x:number,y:number,w:number,h:number,rotation:Furnishing['rotation']=0):Furnishing=>({kind,x,y,w,h,rotation});
const windowAt=(x1:number,y1:number,x2:number,y2:number,sill=.82,height=1.38):Window=>({a:{x:x1,y:y1},b:{x:x2,y:y2},sill,height});
const lounge=[
  furnish('rug',.55,1.35,3.25,2.58),furnish('sofa',.65,1.58,.96,2.45,90),
  furnish('table',1.89,2.02,1.18,.63),furnish('cabinet',3.73,1.1,.38,1.65,90),furnish('plant',.42,.46,.51,.51)
];
const apartmentScene:Scene={...defaultScene,
  furniture:[...lounge,furnish('desk',.44,6.28,1.55,.65),furnish('chair',1.1,7.03,.52,.55),furnish('bed',8.42,.45,1.72,2.21),furnish('cabinet',11.36,.41,.54,2.18,90),furnish('table',8.75,6.05,1.35,1.15),furnish('chair',8.06,6.29,.54,.55),furnish('chair',10.16,6.29,.54,.55,180)],
  windows:[windowAt(1,0,5.6,0),windowAt(7.6,0,10.8,0),windowAt(0,6.2,0,8)]
};
type Example={name:string,scene:Scene,main:Point,relay:Point,probe:Point,placement?:{candidates:Candidate[],focus:Point}};
export const examples:Record<string,Example>={
  apartment:{name:t("普通公寓 · 单层"),scene:apartmentScene,main:{x:2.7,y:2.1},relay:{x:5.5,y:5.7},probe:{x:9.1,y:2.2}},
  studio:{name:t("开放式套房 · 单层"),main:{x:1.2,y:3.2},relay:{x:4.5,y:2.6},probe:{x:6.5,y:1.3},scene:{
    width:8,depth:5.7,height:2.65,notes:[],
    furniture:[...lounge,furnish('bed',5.44,.52,1.65,2),furnish('cabinet',7.42,0,.5,2.37,90)],windows:[windowAt(.8,0,4.6,0)],
    rooms:[room(t("起居区"),0,0,5,5.7),room(t("睡眠区"),5,0,3,3.6),room(t("卫浴"),5,3.6,3,2.1)],
    walls:[wall(5,3.6,5,4.15,'brick'),door(5,4.15,5,5.1),wall(5,5.1,5,5.7,'brick'),wall(5,3.6,8,3.6,'brick')]
  }},
  corridor:{name:t("狭长老公寓 · 单层"),main:{x:2.5,y:3.4},relay:{x:8.5,y:4.9},probe:{x:15,y:2.9},scene:{
    width:17,depth:6,height:2.8,notes:[],
    furniture:[...lounge,furnish('table',6.32,1.28,1.34,.92),furnish('desk',9.32,.55,1.85,.67),furnish('bed',14.28,.62,1.6,2.26)],windows:[windowAt(.84,0,4.4,0),windowAt(13.76,0,16.5,0)],
    rooms:[room(t("客厅"),0,0,5.5,4.2),room(t("餐厅"),5.5,0,3.3,4.2),room(t("书房"),8.8,0,3.7,4.2),room(t("卧室"),12.5,0,4.5,4.2),room(t("走廊"),0,4.2,17,1.8)],
    walls:[wall(5.5,0,5.5,4.2,'brick'),wall(8.8,0,8.8,4.2,'brick'),wall(12.5,0,12.5,4.2,'concrete'),wall(0,4.2,2,4.2,'brick'),door(2,4.2,3.2,4.2,'wood',true),wall(3.2,4.2,7.1,4.2,'brick'),door(7.1,4.2,8.1,4.2,'wood',true),wall(8.1,4.2,10.3,4.2,'brick'),door(10.3,4.2,11.3,4.2),wall(11.3,4.2,14.3,4.2,'brick'),door(14.3,4.2,15.3,4.2,'metal'),wall(15.3,4.2,17,4.2,'brick')]
  }},
  loft:{name:t("挑空 Loft · 夹层"),main:{x:1.9,y:2},relay:{x:5.5,y:5.3,level:1},probe:{x:6.8,y:2},placement:{
    candidates:[{x:1.9,y:2,label:t("主路由 · 入户网线"),ethernet:true},{x:4.75,y:3.15,label:t("楼梯口插座"),ethernet:false},
      {x:5.5,y:5.3,level:1,label:t("夹层书桌旁插座"),ethernet:false}],focus:{x:6.75,y:5.37,level:1}
  },scene:{
    width:9,depth:7,height:2.65,notes:[t("夹层只覆盖住宅后部。楼梯通向夹层平台，上下楼时请实测回程。")],
    furniture:[...lounge,furnish('island',6.2,1.62,1.6,.74),furnish('cabinet',5.18,.18,3.25,.61,180),furnish('table',6.25,5.18,1.45,.87),furnish('chair',6.6,4.5,.56,.57),furnish('chair',6.66,6.12,.56,.57,180),furnish('plant',3.1,5.56,.52,.56)],
    windows:[windowAt(.64,0,3.75,0,.34,2),windowAt(0,.72,0,3.28,.5,1.79),windowAt(5.56,0,7.95,0,.86,1.28)],
    rooms:[room(t("挑空客厅"),0,0,4.2,7),room(t("餐厨"),4.2,0,4.8,3.8),room(t("玄关"),4.2,3.8,4.8,3.2)],
    walls:[door(6,3.8,7,3.8,'glass'),wall(7,3.8,9,3.8,'light')],
    upperFloors:[{name:t("夹层"),height:2.35,slab:'wood',openings:[{x:4.2,y:4.25,w:1.1,h:2.2}],
      stairs:[{from:{x:4.75,y:3.45},to:{x:4.75,y:6.45},width:.92,steps:14}],
      furniture:[furnish('bed',6.01,.48,1.75,2.32),furnish('cabinet',8.42,.53,.47,2.85,90),furnish('desk',6.14,4.56,1.77,.65),furnish('chair',6.74,5.36,.54,.54),furnish('plant',8.25,6.15,.42,.44)],windows:[windowAt(5.68,0,8.35,0,.63,1.4)],
      rooms:[room(t("夹层书房"),5.3,4.25,3.7,2.75),room(t("夹层卧室"),4.2,0,4.8,4.25),room(t("楼梯平台"),4.2,6.45,1.1,.55)],
      walls:[door(5.4,4.25,6.5,4.25),wall(6.5,4.25,9,4.25,'light')]}]
  }},
  duplex:{name:t("混凝土复式 · 两层"),main:{x:2.3,y:2.2},relay:{x:5.8,y:5.95,level:1},probe:{x:8,y:2.6},scene:{
    width:11,depth:8,height:2.9,notes:[t("楼板采用混凝土参数。若楼梯口仍无稳定信号，优先评估预留网口。")],
    furniture:[...lounge,furnish('island',7.75,2.04,1.77,.77),furnish('cabinet',7.04,.17,3.66,.61,180),furnish('table',4.65,3.35,1.25,.9),furnish('chair',5.03,4.36,.52,.54,180)],
    windows:[windowAt(.88,0,5.62,0),windowAt(7.4,0,10.16,0)],
    rooms:[room(t("客厅"),0,0,6.4,5.5),room(t("餐厨"),6.4,0,4.6,5.5),room(t("玄关与楼梯"),0,5.5,11,2.5)],
    walls:[wall(6.4,0,6.4,3.8,'brick'),door(6.4,3.8,6.4,4.8,'glass',true),door(6.3,5.5,7.3,5.5),wall(7.3,5.5,11,5.5,'brick')],
    upperFloors:[{name:t("2 楼"),height:2.7,slab:'concrete',openings:[{x:2.7,y:5.5,w:2.65,h:2.5}],
      stairs:[{from:{x:6.25,y:6.7},to:{x:2.7,y:6.7},width:1.04,steps:16}],
      furniture:[furnish('bed',1.58,.52,1.79,2.2),furnish('cabinet',4.6,.5,.53,2.51,90),furnish('bed',8.23,.65,1.6,2.1),furnish('desk',6.05,3.99,1.69,.65),furnish('chair',6.54,4.71,.51,.52),furnish('plant',9.87,6.42,.48,.48)],windows:[windowAt(.88,0,4.27,0),windowAt(6.47,0,10.05,0)],
      rooms:[room(t("主卧"),0,0,5.2,5.5),room(t("次卧"),5.2,0,5.8,5.5),room(t("过道"),5.35,5.5,5.65,2.5),room(t("平台"),0,5.5,2.7,2.5)],
      walls:[wall(5.2,0,5.2,5.5,'brick'),wall(0,5.5,4.4,5.5,'concrete'),door(5.2,5.5,6.2,5.5,'wood'),wall(6.2,5.5,11,5.5,'brick')]}]
  }}
};
