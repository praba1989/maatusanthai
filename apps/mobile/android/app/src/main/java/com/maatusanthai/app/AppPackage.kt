package com.maatusanthai.app

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

/** The app's own Android features. Their TypeScript side is in src/specs. */
class AppPackage : BaseReactPackage() {
  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =
      when (name) {
        NativeSpeechSpec.NAME -> SpeechModule(reactContext)
        NativePlayerSpec.NAME -> PlayerModule(reactContext)
        NativeBillingSpec.NAME -> BillingModule(reactContext)
        else -> null
      }

  override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
    mapOf(
        NativeSpeechSpec.NAME to info(NativeSpeechSpec.NAME, SpeechModule::class.java),
        NativePlayerSpec.NAME to info(NativePlayerSpec.NAME, PlayerModule::class.java),
        NativeBillingSpec.NAME to info(NativeBillingSpec.NAME, BillingModule::class.java),
    )
  }

  private fun info(name: String, type: Class<*>) =
      ReactModuleInfo(
          name = name,
          className = type.name,
          canOverrideExistingModule = false,
          needsEagerInit = false,
          isCxxModule = false,
          isTurboModule = true,
      )
}
