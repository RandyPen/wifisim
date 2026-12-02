// SPDX-License-Identifier: MIT
// Copyright (c) WiFiSim contributors
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.
import {t} from './i18n';

const speedOfLight=299_792_458;
const courant=.9;

// Air / lossless nonmagnetic dielectric / air, normal incidence.
export function slabTransmission(frequencyMHz:number,permittivity:number,thickness:number){
  const waveNumber=2*Math.PI*frequencyMHz*1e6/speedOfLight;
  const phase=waveNumber*Math.sqrt(permittivity)*thickness;
  return 1/(1+(permittivity-1)**2/(4*permittivity)*Math.sin(phase)**2);
}

export type SlabMesh={nodes:number,padding:number,slabCells:number,steps:number,recordFrom:number,source:number,omega:number,courant:number};
export type SlabKernel=(epsilon:number,mesh:SlabMesh)=>Float64Array;

export function slabExperimentWith(solve:SlabKernel,frequencyMHz:number,permittivity:number,thickness:number,cellsPerWavelength:number){
  if(![frequencyMHz,permittivity,thickness,cellsPerWavelength].every(Number.isFinite)||frequencyMHz<=0||
      permittivity<1||thickness<=0||cellsPerWavelength<12||cellsPerWavelength>96) throw new Error(t("无效的 FDTD 参数。"));
  const wavelength=speedOfLight/(frequencyMHz*1e6);
  const slabCells=Math.ceil(thickness/wavelength*Math.sqrt(permittivity)*cellsPerWavelength);
  const dx=thickness/slabCells;
  const padding=Math.ceil(1.4*wavelength/dx);
  const nodes=2*padding+slabCells+1;
  const omega=2*Math.PI*courant*dx/wavelength;
  const steps=Math.ceil(120*2*Math.PI/omega), recordFrom=Math.ceil(96*2*Math.PI/omega);
  if(nodes*steps>25_000_000) throw new Error(t("网格超出此浏览器算例的计算范围。"));
  const source=Math.floor(padding/3), probe=slabCells+Math.floor(1.67*padding);
  const mesh={nodes,padding,slabCells,steps,recordFrom,source,omega,courant};
  const air=solve(1,mesh), dielectric=solve(permittivity,mesh);
  const transmission=(dielectric[probe]/air[probe])**2;
  const reference=slabTransmission(frequencyMHz,permittivity,thickness);
  const normalized=dielectric.map(value=>value/air[probe]);
  return {transmission,reference,normalized,dx,steps,slabStart:padding,slabEnd:padding+slabCells,source,probe};
}

export function slabExperiment(frequencyMHz:number,permittivity:number,thickness:number,cellsPerWavelength:number){
  return slabExperimentWith(solveReference,frequencyMHz,permittivity,thickness,cellsPerWavelength);
}

function solveReference(epsilon:number,{nodes,padding,slabCells,steps,recordFrom,source,omega,courant}:SlabMesh){
  const boundary=(courant-1)/(courant+1);
  const electric=new Float64Array(nodes),magnetic=new Float64Array(nodes-1);
  const update=new Float64Array(nodes).fill(courant);
  update.fill(courant/epsilon,padding,padding+slabCells);
  const real=new Float64Array(nodes),imaginary=new Float64Array(nodes);
  for(let step=0;step<steps;step++){
    const left=electric[0],leftInner=electric[1],right=electric[nodes-1],rightInner=electric[nodes-2];
    for(let i=0;i<nodes-1;i++) magnetic[i]+=courant*(electric[i+1]-electric[i]);
    for(let i=1;i<nodes-1;i++) electric[i]+=update[i]*(magnetic[i]-magnetic[i-1]);
    // First-order Mur outgoing boundary, in the surrounding air.
    electric[0]=leftInner+boundary*(electric[1]-left);
    electric[nodes-1]=rightInner+boundary*(electric[nodes-2]-right);
    const phase=omega*step;
    electric[source]+=Math.sin(phase)*Math.sin(Math.PI/2*Math.min(1,phase/(2*Math.PI*16)))**2;
    if(step<recordFrom) continue;
    const cos=Math.cos(phase),sin=Math.sin(phase);
    for(let i=0;i<nodes;i++){
      real[i]+=electric[i]*cos;
      imaginary[i]+=electric[i]*sin;
    }
  }
  return real.map((value,i)=>Math.hypot(value,imaginary[i]));
}
