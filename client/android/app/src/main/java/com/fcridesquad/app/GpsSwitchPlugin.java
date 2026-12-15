package com.fcridesquad.app;

import android.Manifest;
import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.location.LocationManager;
import android.provider.Settings;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import androidx.core.location.LocationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.android.gms.common.api.ResolvableApiException;
import com.google.android.gms.location.LocationRequest;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.LocationSettingsRequest;
import com.google.android.gms.location.Priority;

/**
 * Whether the phone's GPS is switched on and the app may use it, and the
 * system's own pop-ups for turning it on and allowing it. Sends a "change"
 * event when GPS is switched on or off.
 */
@CapacitorPlugin(
    name = "GpsSwitch",
    permissions = {
        @Permission(
            alias = "location",
            strings = { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }
        )
    }
)
public class GpsSwitchPlugin extends Plugin {

    private ActivityResultLauncher<IntentSenderRequest> turnOnLauncher;
    private PluginCall turnOnCall;
    private BroadcastReceiver receiver;

    @Override
    public void load() {
        turnOnLauncher = bridge.registerForActivityResult(
            new ActivityResultContracts.StartIntentSenderForResult(),
            result -> finishTurnOn()
        );
        receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                notifyListeners("change", currentStatus());
            }
        };
        ContextCompat.registerReceiver(
            getContext(),
            receiver,
            new IntentFilter(LocationManager.PROVIDERS_CHANGED_ACTION),
            ContextCompat.RECEIVER_NOT_EXPORTED
        );
    }

    @Override
    protected void handleOnDestroy() {
        if (receiver != null) {
            getContext().unregisterReceiver(receiver);
            receiver = null;
        }
        super.handleOnDestroy();
    }

    private JSObject currentStatus() {
        LocationManager manager = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
        JSObject status = new JSObject();
        status.put("enabled", manager != null && LocationManagerCompat.isLocationEnabled(manager));
        status.put("allowed", getPermissionState("location") == PermissionState.GRANTED);
        return status;
    }

    @PluginMethod
    public void status(PluginCall call) {
        call.resolve(currentStatus());
    }

    /** Asks for location permission. Resolves with the status afterwards. */
    @PluginMethod
    public void allow(PluginCall call) {
        if (getPermissionState("location") == PermissionState.GRANTED) {
            call.resolve(currentStatus());
        } else {
            requestPermissionForAlias("location", call, "allowDone");
        }
    }

    @PermissionCallback
    private void allowDone(PluginCall call) {
        call.resolve(currentStatus());
    }

    /** Shows the system's "turn on location" pop-up. Resolves with the status afterwards. */
    @PluginMethod
    public void turnOn(PluginCall call) {
        if (turnOnCall != null) {
            // The pop-up is already up.
            call.resolve(currentStatus());
            return;
        }
        Activity activity = getActivity();
        turnOnCall = call;
        LocationRequest request = new LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 1000).build();
        LocationServices.getSettingsClient(activity)
            .checkLocationSettings(new LocationSettingsRequest.Builder().addLocationRequest(request).setAlwaysShow(true).build())
            .addOnSuccessListener(activity, response -> finishTurnOn())
            .addOnFailureListener(activity, error -> {
                try {
                    if (!(error instanceof ResolvableApiException)) throw error;
                    turnOnLauncher.launch(
                        new IntentSenderRequest.Builder(((ResolvableApiException) error).getResolution().getIntentSender()).build()
                    );
                } catch (Exception unavailable) {
                    // No pop-up on this phone: open its location settings instead.
                    try {
                        activity.startActivity(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS));
                    } catch (Exception ignored) {
                        // Nothing more can be opened.
                    }
                    finishTurnOn();
                }
            });
    }

    private void finishTurnOn() {
        PluginCall call = turnOnCall;
        turnOnCall = null;
        if (call != null) call.resolve(currentStatus());
    }
}
