// Test copy only: lets the test put a pretend weight and pretend exercise into Health Connect.
const fs = require('fs')
const root = process.env.REPO + '/android/app/src/main/'
let k = fs.readFileSync(root + 'java/com/example/foodlog/HealthConnectPlugin.kt', 'utf8').replace(/\r\n/g, '\n')
k = k.replace(/\}\n*$/, `
    @PluginMethod
    fun seed(call: PluginCall) {
        work(call) {
            val now = Instant.now()
            client.insertRecords(listOf(
                WeightRecord(time = now.minusSeconds(3600), zoneOffset = ZoneOffset.UTC, weight = Mass.kilograms(call.getDouble("kg") ?: 80.0), metadata = Metadata.manualEntry()),
                ActiveCaloriesBurnedRecord(startTime = now.minusSeconds(1800), startZoneOffset = ZoneOffset.UTC, endTime = now.minusSeconds(60), endZoneOffset = ZoneOffset.UTC, energy = Energy.kilocalories(call.getDouble("burned") ?: 300.0), metadata = Metadata.manualEntry()),
            ))
            call.resolve()
        }
    }
}
`)
fs.writeFileSync(root + 'java/com/example/foodlog/HealthConnectPlugin.kt', k)
let m = fs.readFileSync(root + 'AndroidManifest.xml', 'utf8')
m = m.replace('<uses-permission android:name="android.permission.health.READ_WEIGHT" />', '<uses-permission android:name="android.permission.health.READ_WEIGHT" />\n    <uses-permission android:name="android.permission.health.WRITE_WEIGHT" />\n    <uses-permission android:name="android.permission.health.WRITE_ACTIVE_CALORIES_BURNED" />')
fs.writeFileSync(root + 'AndroidManifest.xml', m)
