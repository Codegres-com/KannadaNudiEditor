# R8 rules for the release build. Libraries bring their own rules, and classes named in the manifest
# or in layouts are kept automatically. Don't add package-wide -keep rules: they lower the
# obfuscation percentage that Google Play checks.

# Readable line numbers in Play Console crash reports (mapping.txt is included in the .aab).
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

# FragmentManager restores the screens by class name, also from state saved by an older version.
-keepnames class com.kannadanudi.keyboard.*Fragment

# Material's own edge-to-edge helper calls the Window colour setters deprecated in Android 15. Only its
# date picker, bottom sheet and side sheet use it, and this app has none of them, so drop the calls.
# Remove this rule if one of those components is added.
-assumenosideeffects class com.google.android.material.internal.EdgeToEdgeUtils {
    public static void applyEdgeToEdge(...);
}
