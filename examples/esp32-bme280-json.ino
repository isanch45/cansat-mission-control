// CanSat Mission Control — ESP32 + sensor BME280
// Arduino IDE: instal·la les llibreries Adafruit BME280 i Adafruit Unified Sensor.
// Adapta els pins I2C a la placa (p. ex., Steamakers); els predeterminats
// de moltes plaques ESP32 són SDA=21 i SCL=22, però no de totes.
// Envia una línia JSON cada segon a 115200 bauds.

#include <Wire.h>
#include <Adafruit_Sensor.h>
#include <Adafruit_BME280.h>

Adafruit_BME280 bme;
constexpr float PRESSIO_NIVELL_MAR_HPA = 1013.25f; // calibrar abans del vol

void setup() {
  Serial.begin(115200);
  Wire.begin(); // canvia per Wire.begin(SDA_PIN, SCL_PIN) segons la placa
  bool correcte = bme.begin(0x76);
  if (!correcte) correcte = bme.begin(0x77);
  if (!correcte) {
    // Els errors van pel port sèrie; la web ignorarà les línies no JSON.
    Serial.println("ERROR: No s'ha detectat el BME280 (0x76 o 0x77)");
    while (true) delay(1000);
  }
}

void loop() {
  float temperatura = bme.readTemperature();       // °C
  float pressio = bme.readPressure() / 100.0f;     // Pa -> hPa
  float altitud = bme.readAltitude(PRESSIO_NIVELL_MAR_HPA); // estimació

  if (isfinite(temperatura) && isfinite(pressio) && isfinite(altitud)) {
    Serial.print("{\"t\":");
    Serial.print(millis() / 1000UL);
    Serial.print(",\"temp\":");
    Serial.print(temperatura, 2);
    Serial.print(",\"p\":");
    Serial.print(pressio, 2);
    Serial.print(",\"h\":");
    Serial.print(altitud, 2);
    Serial.println("}");
  }
  delay(1000);
}
