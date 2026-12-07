// backend/src/services/driverDocRequirements.js
//
// Which documents a DRIVER must have uploaded, by vehicle type. This is what the admin "documents complete / partial" status counts.
// It must list the same documents as the Driver app's checklist (mobile/src/screens/Driver/DriverDocumentsScreen.js getDocSlots), which is
// what the driver is actually asked to upload. (It used to be one car-style list for everyone, so a bike rider was shown as "partial" for
// not uploading a car interior photo.)
'use strict';

const BASE = ['applicantPhotoUrl', 'govtIdUrl', 'proofOfAddressUrl', 'licenseImageUrl', 'vehicleRegUrl', 'insuranceUrl', 'vehiclePhotoExteriorUrl'];

const BY_TYPE = {
  CAR:        [...BASE, 'roadWorthinessUrl', 'vehiclePhotoInteriorUrl', 'hackneyCertUrl'],
  VAN:        [...BASE, 'roadWorthinessUrl', 'vehiclePhotoInteriorUrl', 'hackneyCertUrl'],
  MOTORCYCLE: [...BASE, 'roadWorthinessUrl', 'riderCardUrl', 'helmetPhotoUrl'],
  BIKE:       [...BASE, 'dispatchPermitUrl', 'guarantorLetterUrl', 'guarantorIdUrl'],
  TRICYCLE:   [...BASE, 'riderCardUrl'],
};

/** Field names on DriverProfile that must be filled for this vehicle type. An unknown type gets the base set only. */
const requiredDriverDocs = (vehicleType) => [...(BY_TYPE[String(vehicleType || '').toUpperCase()] ?? BASE)];

module.exports = { requiredDriverDocs, BY_TYPE, BASE };
