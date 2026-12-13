/**
 * Navigation type definitions for ColocManager (2026 Adaptive 4-Tab Architecture)
 */

import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import { CompositeScreenProps, NavigatorScreenParams } from '@react-navigation/native';

export type ShoppingSegment = 'to_buy' | 'in_stock';

// Auth Stack
export type AuthStackParamList = {
  Login: { email?: string } | undefined;
  Register: { email?: string } | undefined;
  ForgotPassword: { email?: string } | undefined;
};

// Shopping Stack (nested in Shopping / Courses tab — unified Shopping + Inventory)
export type ShoppingStackParamList = {
  ShoppingList: { initialSegment?: ShoppingSegment } | undefined;
  ProductDetail: { productId: string };
  AddProduct: undefined;
};

// Cleaning Stack (nested in Cleaning tab)
export type CleaningStackParamList = {
  CleaningList: undefined;
  CleaningDetail: { taskId: string };
  AddCleaningTask: undefined;
};

// Profile Stack (nested in Profile tab — AdminPortal lives exclusively on RootStack)
export type ProfileStackParamList = {
  ProfileHome: undefined;
  ManageMembers: undefined;
};

// Main Bottom Tabs / Navigation Rail (4 tabs)
export type MainTabParamList = {
  Dashboard: undefined;
  Shopping:
    | {
        screen?: keyof ShoppingStackParamList;
        params?: any;
        initialSegment?: ShoppingSegment;
      }
    | undefined;
  Cleaning: NavigatorScreenParams<CleaningStackParamList> | undefined;
  Profile: NavigatorScreenParams<ProfileStackParamList> | undefined;
};

// Root Stack (wraps everything)
export type RootStackParamList = {
  Auth: NavigatorScreenParams<AuthStackParamList> | undefined;
  JoinCreateGroup: { inviteCode?: string } | undefined;
  Main: NavigatorScreenParams<MainTabParamList> | undefined;
  AdminPortal: undefined;
  SuspendedAccount: undefined;
};

// Screen props types
export type LoginScreenProps = NativeStackScreenProps<AuthStackParamList, 'Login'>;
export type RegisterScreenProps = NativeStackScreenProps<AuthStackParamList, 'Register'>;
export type ForgotPasswordScreenProps = NativeStackScreenProps<AuthStackParamList, 'ForgotPassword'>;

export type JoinCreateGroupScreenProps = NativeStackScreenProps<RootStackParamList, 'JoinCreateGroup'>;
export type AdminPortalScreenProps = NativeStackScreenProps<RootStackParamList, 'AdminPortal'>;
export type SuspendedAccountScreenProps = NativeStackScreenProps<RootStackParamList, 'SuspendedAccount'>;

export type DashboardScreenProps = CompositeScreenProps<
  BottomTabScreenProps<MainTabParamList, 'Dashboard'>,
  NativeStackScreenProps<RootStackParamList>
>;

export type ShoppingListScreenProps = NativeStackScreenProps<ShoppingStackParamList, 'ShoppingList'>;
export type ProductDetailScreenProps = NativeStackScreenProps<ShoppingStackParamList, 'ProductDetail'>;
export type AddProductScreenProps = NativeStackScreenProps<ShoppingStackParamList, 'AddProduct'>;

export type CleaningListScreenProps = NativeStackScreenProps<CleaningStackParamList, 'CleaningList'>;
export type CleaningDetailScreenProps = NativeStackScreenProps<CleaningStackParamList, 'CleaningDetail'>;
export type AddCleaningTaskScreenProps = NativeStackScreenProps<CleaningStackParamList, 'AddCleaningTask'>;

export type ProfileHomeScreenProps = CompositeScreenProps<
  NativeStackScreenProps<ProfileStackParamList, 'ProfileHome'>,
  NativeStackScreenProps<RootStackParamList>
>;
export type ProfileMainScreenProps = ProfileHomeScreenProps;
export type ManageMembersScreenProps = NativeStackScreenProps<ProfileStackParamList, 'ManageMembers'>;
