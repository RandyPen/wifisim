import apartmentTrace from './solver-examples/apartment-5ghz.json';
import loftTrace from './solver-examples/loft-5ghz.json';
import c7Apartment24 from './solver-examples/c7-apartment-24ghz.json';
import c7Apartment5 from './solver-examples/c7-apartment-5ghz.json';
import c7Loft24 from './solver-examples/c7-loft-24ghz.json';
import c7Loft5 from './solver-examples/c7-loft-5ghz.json';
import catalogApartment from './solver-examples/catalog-apartment.json';
import catalogLoft from './solver-examples/catalog-loft.json';
import pathsApartment from './solver-examples/paths-apartment.json';
import pathsLoft from './solver-examples/paths-loft.json';
import demoDefaults from './solver-examples/demo-defaults.json';
import demoCatalog from './solver-examples/demo-catalog.json';
export const exampleTraces:Record<string,{sceneId:string,solver?:string}[]>={
  studio:[...demoDefaults.studio,...demoCatalog.studio],
  corridor:[...demoDefaults.corridor,...demoCatalog.corridor],
  duplex:[...demoDefaults.duplex,...demoCatalog.duplex],
  apartment:[apartmentTrace,c7Apartment24,c7Apartment5,...catalogApartment,...pathsApartment],
  loft:[loftTrace,c7Loft24,c7Loft5,...catalogLoft,...pathsLoft]
};
