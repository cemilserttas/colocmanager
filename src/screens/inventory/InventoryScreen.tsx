import React from 'react';
import { useNavigation } from '@react-navigation/native';
import {
  ShoppingListScreen,
  ShoppingListScreenProps,
} from '../shopping/ShoppingListScreen';

export interface InventoryScreenProps {
  navigation?: ShoppingListScreenProps['navigation'];
  route?: ShoppingListScreenProps['route'];
}

/**
 * Thin compatibility wrapper delegating directly to the unified Courses screen
 * defaulted to the "En stock" (`in_stock`) segment so any route or import stays
 * 100% synchronized with zero drift.
 */
export const InventoryScreen: React.FC<InventoryScreenProps> = ({
  navigation,
  route,
}) => {
  const fallbackNavigation = useNavigation<any>();
  const resolvedNavigation = navigation || fallbackNavigation;
  const resolvedRoute: ShoppingListScreenProps['route'] = {
    ...route,
    params: {
      ...route?.params,
      initialSegment: route?.params?.initialSegment ?? 'in_stock',
    },
  };

  return (
    <ShoppingListScreen
      navigation={resolvedNavigation}
      route={resolvedRoute}
      defaultSegment="in_stock"
    />
  );
};

export default InventoryScreen;
