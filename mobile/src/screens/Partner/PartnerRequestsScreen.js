// mobile/src/screens/Partner/PartnerRequestsScreen.js — the courier's Requests tab.
import React from 'react';
import { useTranslation } from 'react-i18next';
import { partnerAPI, deliveryAPI } from '../../services/api';
import RequestsList from '../../components/home/RequestsList';

export default function PartnerRequestsScreen({ navigation }) {
  const { t } = useTranslation();
  return (
    <RequestsList
      navigation={navigation} kind="delivery"
      getProfile={partnerAPI.getProfile} fetchNearby={partnerAPI.getNearbyRequests}
      newEvent="delivery:incoming_request" cancelEvent="delivery:cancelled"
      accept={deliveryAPI.acceptDelivery} decline={null}
      activeScreen={{ name: 'ActiveDelivery', params: (id) => ({ deliveryId: id }) }}
      strings={{
        topUpTitle: t('incomingDeliveryQueue.topUpRequiredTitle'), dismiss: t('incomingDeliveryQueue.dismiss'), topUp: t('incomingDeliveryQueue.topUp'),
        couldNotAccept: t('incomingDeliveryQueue.couldNotAccept'), unavailable: t('incomingDeliveryQueue.deliveryUnavailable'),
      }}
    />
  );
}
