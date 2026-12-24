plugins { id("com.android.application") }

val key = System.getenv("MADINA_KEYSTORE")

android {
    namespace = "io.github.shakhzodmir.madina"
    compileSdk = 37
    defaultConfig {
        applicationId = "io.github.shakhzodmir.madina"
        minSdk = 26
        targetSdk = 37
        versionCode = (System.getenv("MADINA_BUILD") ?: "1").toInt()
        versionName = "1.0"
    }
    // Сам плеер: его собирает «npm run app» в папку app/www
    sourceSets["main"].assets.srcDir("../../www")
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }
    signingConfigs {
        if (key != null) create("own") {
            storeFile = file(key)
            storePassword = System.getenv("MADINA_KEY_PASSWORD")
            keyAlias = "madina"
            keyPassword = System.getenv("MADINA_KEY_PASSWORD")
        }
    }
    buildTypes {
        release { signingConfig = signingConfigs.getByName(if (key != null) "own" else "debug") }
    }
}

dependencies {
    implementation("androidx.core:core:1.20.0")
    implementation("androidx.activity:activity:1.13.1")
    implementation("androidx.webkit:webkit:1.18.0")
    implementation("androidx.media3:media3-exoplayer:1.11.2")
    implementation("androidx.media3:media3-session:1.11.2")
}
