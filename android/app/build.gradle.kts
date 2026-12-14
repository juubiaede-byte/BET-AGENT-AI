plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.mhanus.betagentai"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.mhanus.betagentai"
        minSdk = 23
        targetSdk = 35
        versionCode = 500
        versionName = "5.0"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}
