package com.maatusanthai.app

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.speech.RecognizerIntent
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext

/**
 * Opens the phone's own speech window (usually Google) and gives back the words. That app listens, so ours needs no
 * microphone permission and never gets the sound.
 */
class SpeechModule(private val context: ReactApplicationContext) :
    NativeSpeechSpec(context), ActivityEventListener {

  private var waiting: Promise? = null

  init {
    context.addActivityEventListener(this)
  }

  override fun invalidate() {
    context.removeActivityEventListener(this)
    super.invalidate()
  }

  override fun listen(language: String, prompt: String, promise: Promise) {
    context.runOnUiQueueThread {
      val activity = context.currentActivity
      if (activity == null || waiting != null) {
        promise.reject("busy", "The speech window cannot open now")
        return@runOnUiQueueThread
      }
      val intent =
          Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
              .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
              .putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)
              .putExtra(RecognizerIntent.EXTRA_PROMPT, prompt)
              .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5)
      waiting = promise
      try {
        activity.startActivityForResult(intent, REQUEST)
      } catch (e: ActivityNotFoundException) {
        waiting = null
        promise.reject("unavailable", "This phone has no speech app")
      }
    }
  }

  override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
    if (requestCode != REQUEST) return
    val promise = waiting ?: return
    waiting = null
    val heard = Arguments.createArray()
    if (resultCode == Activity.RESULT_OK) {
      data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.forEach { heard.pushString(it) }
    } else if (resultCode != Activity.RESULT_CANCELED) {
      promise.reject("failed", "The speech app could not listen")
      return
    }
    promise.resolve(heard)
  }

  override fun onNewIntent(intent: Intent) = Unit

  private companion object {
    const val REQUEST = 7301
  }
}
