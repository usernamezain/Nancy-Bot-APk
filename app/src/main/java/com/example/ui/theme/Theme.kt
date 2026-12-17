package com.example.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.dp

private val BotEngineColorScheme = darkColorScheme(
    primary = BotLime,
    onPrimary = BotBlack,
    primaryContainer = BotLimeDim,
    onPrimaryContainer = BotLime,
    secondary = BotWhite,
    onSecondary = BotBlack,
    secondaryContainer = BotCardElevated,
    onSecondaryContainer = BotWhite,
    tertiary = LogMessageColor,
    onTertiary = BotBlack,
    background = BotBlack,
    onBackground = BotWhite,
    surface = BotBlack,
    onSurface = BotWhite,
    surfaceVariant = BotCard,
    onSurfaceVariant = BotTextSecondary,
    surfaceContainerLowest = BotBlack,
    surfaceContainerLow = BotCard,
    surfaceContainer = BotCard,
    surfaceContainerHigh = BotCardElevated,
    outline = BotBorder,
    outlineVariant = BotBorderSubtle,
    error = LogErrorColor,
    onError = BotWhite
)

private val BotShapes = Shapes(
    small = RoundedCornerShape(10.dp),
    medium = RoundedCornerShape(16.dp),
    large = RoundedCornerShape(22.dp),
    extraLarge = RoundedCornerShape(28.dp)
)

@Composable
fun BotEngineTheme(
    content: @Composable () -> Unit
) {
    MaterialTheme(
        colorScheme = BotEngineColorScheme,
        typography = BotTypography,
        shapes = BotShapes,
        content = content
    )
}
