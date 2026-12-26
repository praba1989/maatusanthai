import { TurboModuleRegistry, type TurboModule } from 'react-native';

/** Android code: android/app/src/main/java/com/maatusanthai/app/BillingModule.kt. iOS has none yet. */
export interface Spec extends TurboModule {
  /** The plans Google Play knows, with the price it will charge, for example "₹99.00". */
  products(ids: ReadonlyArray<string>): Promise<ReadonlyArray<{ id: string; price: string }>>;
  /** Opens Google's payment window. Kind: purchased, pending, cancelled, owned or unavailable. */
  buy(productId: string, accountId: string, profileId: string): Promise<{ kind: string; token: string }>;
  /** Paid purchases our server has not finished yet, for example because the app closed too early. */
  unfinished(): Promise<ReadonlyArray<{ token: string; profileId: string }>>;
}

export default TurboModuleRegistry.get<Spec>('Billing');
