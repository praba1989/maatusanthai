package com.maatusanthai.app

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.MediaController
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.VideoView
import com.facebook.react.bridge.ReactApplicationContext

/** Plays one video full screen with Android's own player, so the app needs no video package. */
class PlayerActivity : Activity() {
  private lateinit var video: VideoView
  private var position = 0

  @Suppress("DEPRECATION") // the newer window insets need Android 11
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val url = intent.getStringExtra(URL)
    if (url == null) {
      finish()
      return
    }
    position = savedInstanceState?.getInt(POSITION) ?: 0

    video = VideoView(this)
    val busy = ProgressBar(this)
    val problem =
        TextView(this).apply {
          text = intent.getStringExtra(ERROR)
          textSize = 18f
          setTextColor(Color.WHITE)
          gravity = Gravity.CENTER
          visibility = View.GONE
        }
    val touch = (48 * resources.displayMetrics.density).toInt()
    val close =
        ImageButton(this).apply {
          setImageResource(android.R.drawable.ic_menu_close_clear_cancel)
          setBackgroundColor(Color.TRANSPARENT)
          contentDescription = intent.getStringExtra(CLOSE)
          setOnClickListener { finish() }
        }
    val screen =
        FrameLayout(this).apply {
          setBackgroundColor(Color.BLACK)
          addView(video, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT, Gravity.CENTER))
          addView(busy, FrameLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT, Gravity.CENTER))
          addView(problem, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT, Gravity.CENTER))
          addView(close, FrameLayout.LayoutParams(touch, touch, Gravity.TOP or Gravity.END))
          // Stay clear of the phone's own buttons, on every model.
          setOnApplyWindowInsetsListener { view, insets ->
            view.setPadding(
                insets.systemWindowInsetLeft,
                insets.systemWindowInsetTop,
                insets.systemWindowInsetRight,
                insets.systemWindowInsetBottom,
            )
            insets
          }
        }
    setContentView(screen)

    val controls = MediaController(this)
    controls.setAnchorView(video)
    video.setMediaController(controls)
    video.setOnPreparedListener {
      busy.visibility = View.GONE
      if (position > 0) video.seekTo(position)
      video.start()
    }
    video.setOnErrorListener { _, _, _ ->
      busy.visibility = View.GONE
      problem.visibility = View.VISIBLE
      true
    }
    video.setVideoURI(Uri.parse(url))
  }

  override fun onPause() {
    super.onPause()
    if (::video.isInitialized) {
      position = video.currentPosition
      video.pause()
    }
  }

  override fun onSaveInstanceState(outState: Bundle) {
    super.onSaveInstanceState(outState)
    outState.putInt(POSITION, position)
  }

  companion object {
    const val URL = "url"
    const val CLOSE = "close"
    const val ERROR = "error"
    private const val POSITION = "position"
  }
}

class PlayerModule(private val context: ReactApplicationContext) : NativePlayerSpec(context) {
  override fun play(url: String, closeLabel: String, errorText: String) {
    context.runOnUiQueueThread {
      context.currentActivity?.let {
        it.startActivity(
            Intent(it, PlayerActivity::class.java)
                .putExtra(PlayerActivity.URL, url)
                .putExtra(PlayerActivity.CLOSE, closeLabel)
                .putExtra(PlayerActivity.ERROR, errorText)
        )
      }
    }
  }
}
