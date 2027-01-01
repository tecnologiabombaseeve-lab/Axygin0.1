package com.axygin.generated

import android.os.Bundle
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import com.chaquo.python.Python
import com.chaquo.python.android.AndroidPlatform

class MainActivity : AppCompatActivity() {
    private external fun helloFromRust(): String
    private external fun helloFromCpp(): String

    companion object {
        init {
            System.loadLibrary("axygin_rust")
            System.loadLibrary("axygin_cpp")
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val output = TextView(this).apply { textSize = 15f; text = "Axygin multi-lang\n" }
        val btn = Button(this).apply { text = "Executar Kotlin + Rust + C++ + Python" }

        btn.setOnClickListener {
            val sb = StringBuilder()
            sb.appendLine("Kotlin: olá do MainActivity!")
            sb.appendLine("Rust JNI: " + runCatching { helloFromRust() }.getOrElse { "erro: ${it.message}" })
            sb.appendLine("C++ JNI: " + runCatching { helloFromCpp() }.getOrElse { "erro: ${it.message}" })
            val pyRes = runCatching {
                if (!Python.isStarted()) Python.start(AndroidPlatform(this@MainActivity))
                val py = Python.getInstance()
                py.getModule("hello_axygin").callAttr("greet", "Axygin").toString()
            }.getOrElse { "erro: ${it.message}" }
            sb.appendLine("Python: $pyRes")
            output.text = sb.toString()
        }

        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(32, 32, 32, 32)
            addView(btn)
            addView(output)
        }
        setContentView(ScrollView(this).apply { addView(layout) })
    }
}
