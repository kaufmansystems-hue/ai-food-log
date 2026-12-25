package com.example.foodlog

import android.content.Intent
import android.net.Uri
import androidx.activity.result.ActivityResult
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.MealType
import androidx.health.connect.client.records.NutritionRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.records.metadata.DataOrigin
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import androidx.health.connect.client.units.Energy
import androidx.health.connect.client.units.Mass
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import java.time.Instant
import java.time.ZoneOffset
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import org.json.JSONObject

/**
 * Writes logged food to Health Connect, and reads weight and active calories burned.
 * Each entry has a permanent id and a version that rises with every edit, so Health Connect
 * replaces a record instead of adding another.
 */
@CapacitorPlugin(name = "HealthConnect")
class HealthConnectPlugin : Plugin() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val client by lazy { HealthConnectClient.getOrCreate(context) }

    private val permissions = mapOf(
        "food" to HealthPermission.getWritePermission(NutritionRecord::class),
        "weight" to HealthPermission.getReadPermission(WeightRecord::class),
        "burned" to HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class),
    )

    /** Run some work, and tell the screens plainly if it failed. */
    private fun work(call: PluginCall, job: suspend () -> Unit) {
        scope.launch {
            try {
                job()
            } catch (e: Exception) {
                call.reject(e.message ?: "Health Connect didn't answer", e)
            }
        }
    }

    private suspend fun granted(): JSArray {
        val have = client.permissionController.getGrantedPermissions()
        return JSArray(permissions.filterValues { it in have }.keys.toList())
    }

    @PluginMethod
    fun status(call: PluginCall) {
        val state = when (HealthConnectClient.getSdkStatus(context)) {
            HealthConnectClient.SDK_AVAILABLE -> "available"
            HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "needs_app"
            else -> "unavailable"
        }
        if (state != "available") {
            call.resolve(JSObject().put("state", state).put("granted", JSArray()))
            return
        }
        work(call) { call.resolve(JSObject().put("state", state).put("granted", granted())) }
    }

    /** Older phones need Google's Health Connect app. */
    @PluginMethod
    fun installApp(call: PluginCall) {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=com.google.android.apps.healthdata"))
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(intent)
        call.resolve()
    }

    /** Opens Android's own screen, where each kind of data can be allowed or refused. */
    @PluginMethod
    fun connect(call: PluginCall) {
        val kinds = call.getArray("kinds")?.toList<String>() ?: emptyList()
        val wanted = kinds.mapNotNull { permissions[it] }.toSet()
        val intent = PermissionController.createRequestPermissionResultContract().createIntent(context, wanted)
        startActivityForResult(call, intent, "connected")
    }

    @ActivityCallback
    fun connected(call: PluginCall, @Suppress("UNUSED_PARAMETER") result: ActivityResult) {
        work(call) { call.resolve(JSObject().put("granted", granted())) }
    }

    private fun meal(name: String?): Int = when (name) {
        "breakfast" -> MealType.MEAL_TYPE_BREAKFAST
        "lunch" -> MealType.MEAL_TYPE_LUNCH
        "dinner" -> MealType.MEAL_TYPE_DINNER
        "snack" -> MealType.MEAL_TYPE_SNACK
        else -> MealType.MEAL_TYPE_UNKNOWN
    }

    private fun grams(entry: JSONObject, key: String, scale: Double = 1.0): Mass? =
        if (entry.has(key)) Mass.grams(entry.getDouble(key) * scale) else null

    private fun record(entry: JSONObject): NutritionRecord {
        val start = Instant.ofEpochMilli(entry.getLong("at"))
        val offset = ZoneOffset.ofTotalSeconds(entry.getInt("offsetSeconds"))
        return NutritionRecord(
            startTime = start,
            startZoneOffset = offset,
            endTime = start.plusSeconds(60),
            endZoneOffset = offset,
            metadata = Metadata.manualEntry(clientRecordId = entry.getString("id"), clientRecordVersion = entry.getLong("version")),
            name = entry.getString("name"),
            mealType = meal(entry.optString("meal")),
            energy = Energy.kilocalories(entry.getDouble("calories")),
            protein = grams(entry, "protein"),
            totalCarbohydrate = grams(entry, "carbs"),
            totalFat = grams(entry, "fat"),
            dietaryFiber = grams(entry, "fiber"),
            sugar = grams(entry, "sugar"),
            sodium = grams(entry, "sodium", 0.001),
        )
    }

    /** New and edited entries. A record with the same id and a higher version replaces the old one. */
    @PluginMethod
    fun write(call: PluginCall) {
        work(call) {
            val entries = call.getArray("entries")
            val records = (0 until entries.length()).map { record(entries.getJSONObject(it)) }
            if (records.isNotEmpty()) client.insertRecords(records)
            call.resolve()
        }
    }

    @PluginMethod
    fun remove(call: PluginCall) {
        work(call) {
            val ids = call.getArray("ids")?.toList<String>() ?: emptyList()
            if (ids.isNotEmpty()) client.deleteRecords(NutritionRecord::class, emptyList(), ids)
            call.resolve()
        }
    }

    /** Everything this app wrote, and nothing from any other app. */
    @PluginMethod
    fun removeAll(call: PluginCall) {
        work(call) {
            client.deleteRecords(NutritionRecord::class, TimeRangeFilter.after(Instant.EPOCH))
            call.resolve()
        }
    }

    /** Give up the permissions. */
    @PluginMethod
    fun disconnect(call: PluginCall) {
        work(call) {
            client.permissionController.revokeAllPermissions()
            call.resolve()
        }
    }

    /** Every weight reading between two moments, oldest first, for the Progress chart. Empty when weight isn't allowed. */
    @PluginMethod
    fun readWeights(call: PluginCall) {
        work(call) {
            val have = client.permissionController.getGrantedPermissions()
            val list = JSArray()
            if (permissions["weight"] in have) {
                val from = Instant.ofEpochMilli(call.getLong("from") ?: 0L)
                val to = Instant.ofEpochMilli(call.getLong("to") ?: System.currentTimeMillis())
                var token: String? = null
                do {
                    val request = ReadRecordsRequest(WeightRecord::class, TimeRangeFilter.between(from, to), ascendingOrder = true, pageSize = 1000, pageToken = token)
                    val page = client.readRecords(request)
                    page.records.forEach { r ->
                        val point = JSObject()
                        point.put("kg", r.weight.inKilograms)
                        point.put("at", r.time.toEpochMilli())
                        list.put(point)
                    }
                    token = page.pageToken
                } while (token != null)
            }
            val out = JSObject()
            out.put("weights", list)
            call.resolve(out)
        }
    }

    /** The latest weight, and active calories burned between two moments. Leaves out what isn't allowed or isn't there. */
    @PluginMethod
    fun read(call: PluginCall) {
        work(call) {
            val have = client.permissionController.getGrantedPermissions()
            val out = JSObject()
            if (permissions["weight"] in have) {
                val request = ReadRecordsRequest(WeightRecord::class, TimeRangeFilter.after(Instant.EPOCH), ascendingOrder = false, pageSize = 1)
                client.readRecords(request).records.firstOrNull()?.let {
                    out.put("weightKg", it.weight.inKilograms)
                    out.put("weighedAt", it.time.toEpochMilli())
                }
            }
            if (permissions["burned"] in have) {
                val from = Instant.ofEpochMilli(call.getLong("from") ?: 0L)
                val to = Instant.ofEpochMilli(call.getLong("to") ?: System.currentTimeMillis())
                burned(from, to)?.let { out.put("burned", it) }
            }
            call.resolve(out)
        }
    }

    /**
     * Health Connect's own total avoids counting a phone and a watch twice, but only uses apps on its
     * priority list. If that leaves nothing, take the one source that recorded the most, never a sum of sources.
     */
    private suspend fun burned(from: Instant, to: Instant): Double? {
        val range = TimeRangeFilter.between(from, to)
        val total = client.aggregate(AggregateRequest(setOf(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL), range))
        total[ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL]?.let { return it.inKilocalories }
        return client.readRecords(ReadRecordsRequest(ActiveCaloriesBurnedRecord::class, range, pageSize = 1000)).records
            .groupBy { it.metadata.dataOrigin.packageName }
            .values
            .maxOfOrNull { source -> source.sumOf { it.energy.inKilocalories } }
    }

    /** What this app has written, for checking nothing was doubled. */
    @PluginMethod
    fun written(call: PluginCall) {
        work(call) {
            // An app may always read what it wrote, so this needs no extra permission.
            val request = ReadRecordsRequest(NutritionRecord::class, TimeRangeFilter.after(Instant.EPOCH), dataOriginFilter = setOf(DataOrigin(context.packageName)), pageSize = 1000)
            val list = JSArray()
            client.readRecords(request).records.forEach {
                list.put(
                    JSObject()
                        .put("id", it.metadata.clientRecordId)
                        .put("version", it.metadata.clientRecordVersion)
                        .put("name", it.name)
                        .put("mealType", it.mealType)
                        .put("at", it.startTime.toEpochMilli())
                        .put("calories", it.energy?.inKilocalories)
                        .put("protein", it.protein?.inGrams)
                        .put("carbs", it.totalCarbohydrate?.inGrams)
                        .put("fat", it.totalFat?.inGrams)
                        .put("fiber", it.dietaryFiber?.inGrams)
                        .put("sugar", it.sugar?.inGrams)
                        .put("sodium", it.sodium?.inGrams),
                )
            }
            call.resolve(JSObject().put("records", list))
        }
    }
}
