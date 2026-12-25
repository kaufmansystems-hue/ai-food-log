package com.example.foodlog

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.le.BluetoothLeScanner
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.content.Intent
import android.location.LocationManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.activity.result.ActivityResult
import androidx.core.location.LocationManagerCompat
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import java.util.UUID

/**
 * Finds an Etekcity ESF-551 scale over Bluetooth and passes its messages to the screens, which read them.
 * It only listens: nothing is written to the scale except "send me your readings". It works only while a weigh-in is open.
 */
@SuppressLint("MissingPermission")
@CapacitorPlugin(
    name = "BodyScale",
    permissions = [
        Permission(alias = "nearby", strings = [Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT]),
        // Up to Android 11, finding any Bluetooth device counts as location.
        Permission(alias = "location", strings = [Manifest.permission.ACCESS_FINE_LOCATION]),
    ],
)
class ScalePlugin : Plugin() {

    private companion object {
        const val MAKER = 0x06D0
        /** The ESF-551's two model numbers. The maker's kitchen scales and other models have different ones. */
        val MODELS = setOf(1, 2)
        val SERVICE: UUID = UUID.fromString("0000fff0-0000-1000-8000-00805f9b34fb")
        val READINGS: UUID = UUID.fromString("0000fff1-0000-1000-8000-00805f9b34fb")
        val NOTIFY_SETTING: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
        const val LOOK_AGAIN_MS = 800L
    }

    /** Everything that changes these happens on the main thread, so nothing overlaps. */
    private val main = Handler(Looper.getMainLooper())
    private var active = false
    private var scanner: BluetoothLeScanner? = null
    private var gatt: BluetoothGatt? = null

    private val adapter: BluetoothAdapter?
        get() = (context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter

    private val permission = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) "nearby" else "location"

    @PluginMethod
    fun start(call: PluginCall) {
        if (adapter == null) {
            call.reject("No Bluetooth", "no_bluetooth")
        } else if (getPermissionState(permission) != PermissionState.GRANTED) {
            requestPermissionForAlias(permission, call, "permitted")
        } else {
            checkOn(call)
        }
    }

    @PermissionCallback
    fun permitted(call: PluginCall) {
        if (getPermissionState(permission) == PermissionState.GRANTED) checkOn(call) else call.reject("Not allowed", "denied")
    }

    private fun checkOn(call: PluginCall) {
        if (adapter?.isEnabled == true) begin(call) else startActivityForResult(call, Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE), "turnedOn")
    }

    @ActivityCallback
    fun turnedOn(call: PluginCall, result: ActivityResult) {
        if (result.resultCode == Activity.RESULT_OK) begin(call) else call.reject("Bluetooth is off", "bluetooth_off")
    }

    private fun begin(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            val location = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
            if (!LocationManagerCompat.isLocationEnabled(location)) {
                call.reject("Location is off", "location_off")
                return
            }
        }
        main.post {
            end()
            active = true
            look()
            call.resolve()
        }
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        main.post {
            end()
            call.resolve()
        }
    }

    /** The app went away: let go of the scale, and tell the screen so it can offer to try again. */
    override fun handleOnStop() {
        if (!active) return
        end()
        tell("stopped")
    }

    override fun handleOnDestroy() {
        end()
    }

    private fun tell(state: String) {
        notifyListeners("state", JSObject().put("state", state))
    }

    private fun look() {
        if (!active) return
        try {
            val found = adapter?.bluetoothLeScanner ?: throw IllegalStateException("Bluetooth is off")
            scanner = found
            found.startScan(null, ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(), scan)
            tell("looking")
        } catch (e: Exception) {
            fail()
        }
    }

    private fun fail() {
        end()
        tell("failed")
    }

    private fun stopLooking() {
        try {
            scanner?.stopScan(scan)
        } catch (e: Exception) {
            // Bluetooth was turned off, which stops it anyway.
        }
        scanner = null
    }

    private fun letGo() {
        try {
            gatt?.disconnect()
            gatt?.close()
        } catch (e: Exception) {
            // Already gone.
        }
        gatt = null
    }

    private fun end() {
        active = false
        stopLooking()
        letGo()
    }

    /** The maker's own model number when the scale sends it, else its name. */
    private fun isScale(result: ScanResult): Boolean {
        val record = result.scanRecord ?: return false
        val data = record.getManufacturerSpecificData(MAKER)
        if (data != null && data.size >= 9) return (((data[7].toInt() and 0xff) shl 8) or (data[8].toInt() and 0xff)) in MODELS
        val name = record.deviceName ?: return false
        return name.startsWith("Etekcity", ignoreCase = true) && name.contains("Fitness Scale", ignoreCase = true)
    }

    private val scan = object : ScanCallback() {
        override fun onScanResult(callbackType: Int, result: ScanResult) {
            if (!isScale(result)) return
            main.post { if (active && gatt == null) connect(result.device) }
        }

        override fun onScanFailed(errorCode: Int) {
            main.post { if (active) fail() }
        }
    }

    private fun connect(device: BluetoothDevice) {
        stopLooking()
        tell("connecting")
        try {
            gatt = device.connectGatt(context, false, readings, BluetoothDevice.TRANSPORT_LE)
        } catch (e: Exception) {
            fail()
        }
    }

    /** The scale sleeps or drops off when nobody is on it, so look for it again. */
    private fun lost(from: BluetoothGatt) {
        if (gatt !== from) return
        letGo()
        if (active) main.postDelayed({ if (gatt == null && scanner == null) look() }, LOOK_AGAIN_MS)
    }

    private val readings = object : BluetoothGattCallback() {
        override fun onConnectionStateChange(g: BluetoothGatt, status: Int, newState: Int) {
            main.post {
                if (gatt !== g) return@post
                val connected = status == BluetoothGatt.GATT_SUCCESS && newState == BluetoothProfile.STATE_CONNECTED
                if (!connected || !g.discoverServices()) lost(g)
            }
        }

        @Suppress("DEPRECATION")
        override fun onServicesDiscovered(g: BluetoothGatt, status: Int) {
            main.post {
                if (gatt !== g) return@post
                val source = g.getService(SERVICE)?.getCharacteristic(READINGS)
                val setting = source?.getDescriptor(NOTIFY_SETTING)
                if (source == null || setting == null || !g.setCharacteristicNotification(source, true)) {
                    lost(g)
                    return@post
                }
                val on = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    g.writeDescriptor(setting, on)
                } else {
                    setting.value = on
                    g.writeDescriptor(setting)
                }
            }
        }

        override fun onDescriptorWrite(g: BluetoothGatt, descriptor: BluetoothGattDescriptor, status: Int) {
            main.post {
                if (gatt !== g) return@post
                if (status == BluetoothGatt.GATT_SUCCESS) tell("connected") else lost(g)
            }
        }

        // Android 13 and newer
        override fun onCharacteristicChanged(g: BluetoothGatt, c: BluetoothGattCharacteristic, value: ByteArray) = pass(g, value)

        // Android 12 and older
        @Deprecated("Deprecated in Java")
        @Suppress("DEPRECATION")
        override fun onCharacteristicChanged(g: BluetoothGatt, c: BluetoothGattCharacteristic) {
            c.value?.let { pass(g, it) }
        }

        private fun pass(g: BluetoothGatt, value: ByteArray) {
            val hex = value.joinToString("") { "%02x".format(it) }
            main.post { if (gatt === g) notifyListeners("frame", JSObject().put("hex", hex)) }
        }
    }
}
