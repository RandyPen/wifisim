import type {Band} from './radio';

export type RouterChannel={frequencyMHz:number,channel:number,bandwidthMHz:number,mode:string,powerDbm:number,portPowerDbm:readonly number[],peakGainDbi:number,report:string,source:string,gainSource?:string};
type RouterProfile={id:string,name:string,standard:string,fccId:string,manufacturer:string,dimensions:readonly [number,number,number],antennas:number,channels:Partial<Record<Band,RouterChannel>>};

export const archerC7={
  id:'tplink-archer-c7-v5-us',
  name:'TP-Link Archer C7 V5 (US)',
  standard:'WiFi 5',dimensions:[243,160.6,32.5],antennas:3,
  fccId:'TE7C7V5',
  manufacturer:'https://www.tp-link.com/us/home-networking/wifi-router/archer-c7/',
  channels:{
    2.4:{frequencyMHz:2437,channel:6,bandwidthMHz:20,mode:'802.11n HT20 MCS0',powerDbm:24.75,portPowerDbm:[20.31,19.72,19.87],peakGainDbi:3,
      report:'Sporton FR792923AA, §1.1.2 / Appendix C',
      source:'https://fccid.io/TE7C7V5/Test-Report/TE7C7V5-RF-test-report-2-4GHz-1207-3665226.pdf'},
    5:{frequencyMHz:5180,channel:36,bandwidthMHz:20,mode:'802.11ac VHT20 MCS0',powerDbm:25.76,portPowerDbm:[20.89,20.92,21.14],peakGainDbi:5,
      report:'Sporton FR792923AB, §1.1.2 / Appendix C',
      source:'https://fccid.io/TE7C7V5/Test-Report/TE7C7V5-RF-test-report-5GHz-1207-3665241.pdf'}
  }
} as const satisfies RouterProfile;
export const c7Channel=(band:Band)=>band===6?undefined:archerC7.channels[band];

const ax55Reports='https://fccid.io/2AXJ4AX55V4/Test-Report/';
const ax73Reports='https://fccid.io/2AXJ4AX73V2/Test-Report/';
const axe75Reports='https://fccid.io/2AXJ4AXE75/Test-Report/';

function he20(frequencyMHz:number,channel:number,powerDbm:number,portPowerDbm:number[],peakGainDbi:number,report:string,source:string,gainSource?:string):RouterChannel{
  return {frequencyMHz,channel,bandwidthMHz:20,mode:'802.11ax HE20 MCS0',powerDbm,portPowerDbm,peakGainDbi,report,source,gainSource};
}

export const routerProfiles:RouterProfile[]=[archerC7,{
  id:'tplink-archer-ax55-v4-us',name:'TP-Link Archer AX55 V4 (US)',standard:'WiFi 6',fccId:'2AXJ4AX55V4',
  manufacturer:'https://www.tp-link.com/us/home-networking/wifi-router/archer-ax55/',dimensions:[261.1,134.5,41],antennas:4,
  channels:{
    2.4:he20(2437,6,29.42,[26.33,26.48],1.95,'MRT 2308TW0104-U2 §2.4 / §6.3.5',ax55Reports+'2308TW0104-U2-FCC-Part-15-247-Wi-Fi-2-4G-Part1-6845429.pdf'),
    5:he20(5180,36,26.23,[23.76,22.61],2.47,'MRT 2308TW0104-U3 §2.4 / §6.3.5',ax55Reports+'2308TW0104-U3-FCC-Part-15-407-Wi-Fi-5G-Part2-6845177.pdf',ax55Reports+'2308TW0104-U3-FCC-Part-15-407-Wi-Fi-5G-Part1-6845176.pdf')
  }
},{
  id:'tplink-archer-ax73-v2-us',name:'TP-Link Archer AX73 V2 (US)',standard:'WiFi 6',fccId:'2AXJ4AX73V2',
  manufacturer:'https://www.tp-link.com/us/home-networking/wifi-router/archer-ax73/',dimensions:[272.5,147.2,49.2],antennas:6,
  channels:{
    2.4:he20(2437,6,29.14,[26.11,26.14],2,'BTL-FCCP-1-2204C236，天线表及附录 F',ax73Reports+'12-FCC-Test-Report-WLAN-2-4G-R00-part1-6035910.pdf'),
    5:he20(5180,36,27.44,[20.85,21.52,22.04,21.19],1.95,'BTL-FCCP-2-2204C236，天线表及附录 F',ax73Reports+'12-FCC-Test-Report-WLAN-5G-Band-1-4-R00-part3-6035976.pdf',ax73Reports+'12-FCC-Test-Report-WLAN-5G-Band-1-4-R00-part1-6035962.pdf')
  }
},{
  id:'tplink-archer-axe75-v1-us',name:'TP-Link Archer AXE75 V1 (US)',standard:'WiFi 6E',fccId:'2AXJ4AXE75',
  manufacturer:'https://www.tp-link.com/us/home-networking/wifi-router/archer-axe75/v1/',dimensions:[272.5,147.2,49.2],antennas:6,
  channels:{
    2.4:he20(2437,6,29.69,[26.63,26.73],2.1,'MRT 2108TW0006-U1 §2.4 / §6.3.5',axe75Reports+'2108TW0006-U1-FCC-DTS-Test-Report-Wi-Fi-2-4G-Part1-5665001.pdf'),
    5:he20(5180,36,27.71,[24.67,24.73],3.02,'MRT 2108TW0006-U2 §2.4 / §6.3.5',axe75Reports+'2108TW0006-U2-FCC-NII-Test-Report-Wi-Fi-5G-Rev01-Part2-5665026.pdf',axe75Reports+'2108TW0006-U2-FCC-NII-Test-Report-Wi-Fi-5G-Rev01-Part1-5665025.pdf'),
    6:he20(6115,33,11.83,[8.73,8.90],2,'MRT 2108RSU086-U1，信道 33 CDD，Nss=1','https://fccid.io/m/c20f0f7168167eadd2cf28ed91a5c61a8f5b89c86a723b11a2f49a7b935ec03e.pdf')
  }
}];
export function routerProfile(id:string){
  const profile=routerProfiles.find(item=>item.id===id);
  if(!profile) throw new Error(`未知路由器型号 ${id}。`);
  return profile;
}
