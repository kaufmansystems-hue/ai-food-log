package com.example.foodlog

import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.NoCredentialException
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/**
 * Sign in with Google using the phone's own account picker (Android's Credential Manager).
 * It gives back Google's sign-in (an ID token); the Worker checks it with Google. Nothing secret is kept here.
 * The client ID is the website's Google client ID, which Google uses to know which app is asking.
 * Google also checks this app's signing certificate (its SHA-1) against the Android client set up on Google's website.
 */
@CapacitorPlugin(name = "GoogleSignIn")
class GoogleSignInPlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    @PluginMethod
    fun signIn(call: PluginCall) {
        val clientId = call.getString("clientId")
        if (clientId.isNullOrBlank()) {
            call.reject("No Google client ID")
            return
        }
        val option = GetGoogleIdOption.Builder()
            // Every Google account on the phone, not only ones that signed in before.
            .setFilterByAuthorizedAccounts(false)
            .setServerClientId(clientId)
            .setAutoSelectEnabled(false)
            .build()
        val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
        val manager = CredentialManager.create(context)
        scope.launch {
            try {
                val credential = manager.getCredential(activity, request).credential
                if (credential is CustomCredential && credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
                    val google = GoogleIdTokenCredential.createFrom(credential.data)
                    call.resolve(JSObject().put("idToken", google.idToken))
                } else {
                    call.reject("Google didn't send a sign-in")
                }
            } catch (e: GetCredentialCancellationException) {
                call.reject("cancelled")
            } catch (e: NoCredentialException) {
                call.reject("There's no Google account on this phone. Add one in the phone's Settings, then try again.")
            } catch (e: GetCredentialException) {
                call.reject(e.message ?: "Google sign-in didn't work")
            } catch (e: Exception) {
                call.reject(e.message ?: "Google sign-in didn't work")
            }
        }
    }

    /** Forget which account was picked, so the picker shows again after signing out. */
    @PluginMethod
    fun signOut(call: PluginCall) {
        val manager = CredentialManager.create(context)
        scope.launch {
            try {
                manager.clearCredentialState(ClearCredentialStateRequest())
            } catch (_: Exception) {
            }
            call.resolve()
        }
    }
}
