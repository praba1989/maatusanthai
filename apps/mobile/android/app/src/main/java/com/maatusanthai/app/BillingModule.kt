package com.maatusanthai.app

import com.android.billingclient.api.BillingClient
import com.android.billingclient.api.BillingClient.BillingResponseCode
import com.android.billingclient.api.BillingClient.ProductType
import com.android.billingclient.api.BillingClientStateListener
import com.android.billingclient.api.BillingFlowParams
import com.android.billingclient.api.BillingResult
import com.android.billingclient.api.PendingPurchasesParams
import com.android.billingclient.api.ProductDetails
import com.android.billingclient.api.Purchase
import com.android.billingclient.api.PurchasesUpdatedListener
import com.android.billingclient.api.QueryProductDetailsParams
import com.android.billingclient.api.QueryPurchasesParams
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.WritableMap

/**
 * Google Play's payment window. This class never adds credits and never acknowledges or consumes a purchase: our
 * server asks Google about the purchase token, adds the credits and then consumes it.
 * All fields are used on the main thread only.
 */
class BillingModule(private val context: ReactApplicationContext) :
    NativeBillingSpec(context), PurchasesUpdatedListener {

  private val waiters = mutableListOf<(BillingResult) -> Unit>()
  private var paying: Promise? = null
  private var client: BillingClient? = null

  override fun invalidate() {
    context.runOnUiQueueThread {
      client?.endConnection()
      client = null
    }
    super.invalidate()
  }

  override fun products(ids: ReadableArray, promise: Promise) {
    val wanted = (0 until ids.size()).mapNotNull { ids.getString(it) }
    withClient(promise) { billing ->
      find(billing, wanted, promise) { found ->
        val list = Arguments.createArray()
        for (product in found) {
          val price = product.oneTimePurchaseOfferDetails?.formattedPrice ?: continue
          list.pushMap(
              Arguments.createMap().apply {
                putString("id", product.productId)
                putString("price", price)
              }
          )
        }
        promise.resolve(list)
      }
    }
  }

  override fun buy(productId: String, accountId: String, profileId: String, promise: Promise) {
    withClient(promise) { billing ->
      find(billing, listOf(productId), promise) { found ->
        val product = found.firstOrNull()
        val activity = context.currentActivity
        when {
          product == null -> promise.resolve(outcome("unavailable"))
          activity == null || paying != null -> promise.reject("busy", "The payment window cannot open now")
          else -> {
            val item = BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(product)
            product.oneTimePurchaseOfferDetails?.offerToken?.let { item.setOfferToken(it) }
            val flow =
                BillingFlowParams.newBuilder()
                    .setProductDetailsParamsList(listOf(item.build()))
                    .setObfuscatedAccountId(accountId)
                    .setObfuscatedProfileId(profileId)
                    .build()
            paying = promise
            val opened = billing.launchBillingFlow(activity, flow)
            if (opened.responseCode != BillingResponseCode.OK) finish(opened, null)
          }
        }
      }
    }
  }

  override fun unfinished(promise: Promise) {
    withClient(promise) { billing ->
      val query = QueryPurchasesParams.newBuilder().setProductType(ProductType.INAPP).build()
      billing.queryPurchasesAsync(query) { result, purchases ->
        if (result.responseCode != BillingResponseCode.OK) {
          fail(promise, result)
          return@queryPurchasesAsync
        }
        val list = Arguments.createArray()
        for (purchase in purchases) {
          if (purchase.purchaseState != Purchase.PurchaseState.PURCHASED) continue
          list.pushMap(
              Arguments.createMap().apply {
                putString("token", purchase.purchaseToken)
                putString("profileId", purchase.accountIdentifiers?.obfuscatedProfileId ?: "")
              }
          )
        }
        promise.resolve(list)
      }
    }
  }

  /** Google's answer after the payment window closes. It can also come when nobody here waits; then `unfinished` finds it. */
  override fun onPurchasesUpdated(result: BillingResult, purchases: List<Purchase>?) {
    context.runOnUiQueueThread { finish(result, purchases?.firstOrNull()) }
  }

  private fun finish(result: BillingResult, purchase: Purchase?) {
    val promise = paying ?: return
    paying = null
    when (result.responseCode) {
      BillingResponseCode.OK ->
          when (purchase?.purchaseState) {
            Purchase.PurchaseState.PURCHASED -> promise.resolve(outcome("purchased", purchase.purchaseToken))
            Purchase.PurchaseState.PENDING -> promise.resolve(outcome("pending", purchase.purchaseToken))
            else -> promise.reject("failed", "Google Play gave no purchase")
          }
      BillingResponseCode.USER_CANCELED -> promise.resolve(outcome("cancelled"))
      BillingResponseCode.ITEM_ALREADY_OWNED -> promise.resolve(outcome("owned"))
      BillingResponseCode.BILLING_UNAVAILABLE,
      BillingResponseCode.ITEM_UNAVAILABLE,
      BillingResponseCode.FEATURE_NOT_SUPPORTED -> promise.resolve(outcome("unavailable"))
      else -> fail(promise, result)
    }
  }

  private fun find(billing: BillingClient, ids: List<String>, promise: Promise, use: (List<ProductDetails>) -> Unit) {
    if (ids.isEmpty()) {
      use(emptyList())
      return
    }
    val wanted =
        ids.map { QueryProductDetailsParams.Product.newBuilder().setProductId(it).setProductType(ProductType.INAPP).build() }
    val query = QueryProductDetailsParams.newBuilder().setProductList(wanted).build()
    billing.queryProductDetailsAsync(query) { result, answer ->
      context.runOnUiQueueThread {
        if (result.responseCode == BillingResponseCode.OK) use(answer.productDetailsList) else fail(promise, result)
      }
    }
  }

  /** Connects to Google Play the first time; later the library connects again by itself. */
  private fun withClient(promise: Promise, use: (BillingClient) -> Unit) {
    context.runOnUiQueueThread {
      val billing =
          client
              ?: BillingClient.newBuilder(context)
                  .setListener(this)
                  .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
                  .enableAutoServiceReconnection()
                  .build()
                  .also { client = it }
      if (billing.isReady) {
        use(billing)
        return@runOnUiQueueThread
      }
      waiters.add { result ->
        if (result.responseCode == BillingResponseCode.OK) use(billing) else fail(promise, result)
      }
      if (waiters.size > 1) return@runOnUiQueueThread // already connecting
      billing.startConnection(
          object : BillingClientStateListener {
            override fun onBillingSetupFinished(result: BillingResult) = connected(result)

            override fun onBillingServiceDisconnected() = Unit
          }
      )
    }
  }

  private fun connected(result: BillingResult) {
    context.runOnUiQueueThread {
      val ready = waiters.toList()
      waiters.clear()
      ready.forEach { it(result) }
    }
  }

  private fun fail(promise: Promise, result: BillingResult) {
    val unavailable =
        result.responseCode == BillingResponseCode.BILLING_UNAVAILABLE ||
            result.responseCode == BillingResponseCode.FEATURE_NOT_SUPPORTED
    promise.reject(if (unavailable) "unavailable" else "failed", "Google Play answered ${result.responseCode}")
  }

  private fun outcome(kind: String, token: String = ""): WritableMap =
      Arguments.createMap().apply {
        putString("kind", kind)
        putString("token", token)
      }
}
