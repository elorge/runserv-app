// mobile/src/screens/Driver/DriverRequestsScreen.js — the driver's Requests tab.
import React from 'react';
import { useTranslation } from 'react-i18next';
import { driverAPI, rideAPI } from '../../services/api';
import RequestsList from '../../components/home/RequestsList';

export default function DriverRequestsScreen({ navigation }) {
  const { t } = useTranslation();
  return (
    <RequestsList
      navigation={navigation} kind="ride"
      getProfile={driverAPI.getProfile} fetchNearby={driverAPI.getNearbyRequests}
      newEvent="ride:new_request" cancelEvent="ride:cancelled"
      accept={rideAPI.acceptRide} decline={rideAPI.declineRide}
      activeScreen={{ name: 'ActiveRide', params: (id) => ({ rideId: id }) }}
      strings={{
        topUpTitle: t('incomingRideQueue.topUpRequiredTitle'), dismiss: t('incomingRideQueue.dismiss'), topUp: t('incomingRideQueue.topUp'),
        couldNotAccept: t('incomingRideQueue.couldNotAcceptTitle'), unavailable: t('incomingRideQueue.thisRideMayNoLongerBeAvailable'),
      }}
    />
  );
}
