import type {Band} from './radio';

export const archerC7={
  id:'tplink-archer-c7-v5-us',
  name:'TP-Link Archer C7 V5 (US)',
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
} as const;
export const c7Channel=(band:Band)=>band===6?undefined:archerC7.channels[band];
