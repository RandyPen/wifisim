// A normalized planning model for one 20 MHz spatial stream.
export const defaultNoiseFloor=-95;
export const minNoiseFloor=-110;
export const maxNoiseFloor=-75;
export const usableSnr=5;
export const recommendedSnr=20;
export const maxRateMbps=65*.65;

export function linkRateMbps(snrDb:number){
  // Fade in a marginal link instead of granting full coverage at one RSSI.
  const delivery=Math.max(0,Math.min(1,(snrDb-usableSnr)/6));
  const spectralEfficiency=Math.log2(1+10**((snrDb-6)/10));
  return Math.min(maxRateMbps,20*.65*spectralEfficiency)*delivery;
}

export function relayedRateMbps(backhaul:number,access:number,sharedAirtime:boolean){
  if(backhaul<=0||access<=0) return 0;
  // For a single flow the two shared-channel transmissions take additive airtime.
  return sharedAirtime?1/(1/backhaul+1/access):Math.min(backhaul,access);
}
