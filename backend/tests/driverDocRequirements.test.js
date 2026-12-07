const { requiredDriverDocs, BASE } = require('../src/services/driverDocRequirements');

describe('required driver documents by vehicle type', () => {
  test('a bike rider is not asked for car documents', () => {
    const bike = requiredDriverDocs('BIKE');
    for (const carOnly of ['vehiclePhotoInteriorUrl', 'hackneyCertUrl', 'roadWorthinessUrl', 'vehicleInspectionUrl']) expect(bike).not.toContain(carOnly);
    expect(bike).toEqual(expect.arrayContaining(['dispatchPermitUrl', 'guarantorLetterUrl', 'guarantorIdUrl']));
  });
  test('a keke driver gets the base set plus the rider card, and no car documents', () => {
    const t = requiredDriverDocs('tricycle');
    expect(t).toContain('riderCardUrl'); expect(t).not.toContain('vehiclePhotoInteriorUrl'); expect(t).not.toContain('roadWorthinessUrl');
  });
  test('cars and vans still need the interior photo, road-worthiness and hackney permit', () => {
    for (const ty of ['CAR', 'VAN']) expect(requiredDriverDocs(ty)).toEqual(expect.arrayContaining(['vehiclePhotoInteriorUrl', 'roadWorthinessUrl', 'hackneyCertUrl']));
  });
  test('a motorcycle needs the rider card and helmet photo', () => {
    expect(requiredDriverDocs('MOTORCYCLE')).toEqual(expect.arrayContaining(['riderCardUrl', 'helmetPhotoUrl', 'roadWorthinessUrl']));
  });
  test('every type needs the personal documents and the licence; an unknown type gets the base set', () => {
    for (const ty of ['CAR', 'VAN', 'MOTORCYCLE', 'BIKE', 'TRICYCLE']) expect(requiredDriverDocs(ty)).toEqual(expect.arrayContaining(['applicantPhotoUrl', 'govtIdUrl', 'licenseImageUrl']));
    expect(requiredDriverDocs('SPACESHIP')).toEqual(BASE);
  });
  test('the caller cannot change the shared table', () => { requiredDriverDocs('CAR').push('x'); expect(requiredDriverDocs('CAR')).not.toContain('x'); });
});
