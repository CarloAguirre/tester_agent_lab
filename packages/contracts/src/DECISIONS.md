# k-Calc · Decisiones de cálculo y contrato

Fuentes, todas en `prototipo/design/`: `casos-de-uso.md.docx` (CU y RN), `DESIGN.md.docx` y `maqueta.html`. Los números de línea se refieren a `maqueta.html`.

## Arquitectura

- El backend es la única autoridad de cálculo, incluida la vista previa. La interfaz no calcula: envía tokens a `POST /api/calculate`.
- El historial, la hora, el id, la voz y la frase escuchada viven solo en el navegador (RN-11, RN-12) y no forman parte del contrato.
- No hay base de datos ni migraciones.
- **Discrepancia:** los casos de uso piden "Sin backend" y RN-11 dice "Nada se envía a un servidor". La EDT exige calcular en el backend y prevalece. Solo viajan los tokens y el porcentaje de la operación; el servidor no debe guardarlos ni escribirlos en logs.

## Contrato de `POST /api/calculate`

| `operation` | Uso | Campos |
|---|---|---|
| `evaluate` | `=` | `tokens` |
| `preview` | Resultado parcial | `tokens`; admite un operador final, que se ignora al calcular |
| `add-vat` | `+ IVA` | `tokens` |
| `remove-vat` | `− IVA` | `tokens` |
| `discount` | Botón Descuento | `tokens` (la base) y `percent` |

- Las operaciones en curso se evalúan primero; el IVA o el descuento se aplica sobre ese resultado (CU-02 A3, CU-04 A3).
- Cualquier campo adicional se rechaza. Así, una tasa enviada por el cliente no se ignora en silencio (RN-01).
- `evaluate` con exactamente `base − p %` devuelve `dto`, igual que `discount` (RN-07, CU-04 A2).
- `preview` devuelve el mismo valor, ya redondeado, que devolvería `evaluate` sin el operador final. La interfaz muestra el desglose y registra en el historial solo al confirmar.
- `expression` usa `−`, `×` y `÷` y cifras en formato chileno, sin " =" ni espacio final. La interfaz agrega " =" en el display (línea 369), no en el historial.

### Errores

La respuesta lleva códigos y la interfaz pone el texto.

| Código | Origen | Texto en la interfaz |
|---|---|---|
| `MALFORMED_REQUEST` | Cuerpo, operación o campos inválidos; también JSON ilegible | Sin texto aprobado: error de integración |
| `UNKNOWN_TOKEN` | Token fuera del contrato | Sin texto aprobado: error de integración |
| `INVALID_NUMBER` | Número no finito | Sin texto aprobado: error de integración |
| `TOO_MANY_DIGITS` | RN-09 | "Máximo 15 dígitos por número." |
| `INCOMPLETE_SEQUENCE` con `operator` | CU-01 A3 | "Falta un número después de ×." En IVA: "Ingresa un monto antes de usar IVA." |
| `INCOMPLETE_SEQUENCE` sin `operator` | CU-01 A1, CU-02 A1, CU-04 A1, CU-05 A2 | El texto del caso de uso según el control presionado |
| `INVALID_SEQUENCE` | Números seguidos, `%` repetido o número tras `%` | "Después de % elige una operación." si aplica CU-05 A4 |
| `DIVISION_BY_ZERO` | RN-08, al calcular | "No se puede dividir por cero." |
| `ZERO_AMOUNT` | CU-02 A2, al calcular el IVA | "Ingresa un monto distinto de cero." |
| `RESULT_OUT_OF_RANGE` | Resultado o cifra del desglose con más de 15 dígitos enteros | Sin texto aprobado; ver Aceptación humana |

El parser no detecta los tres últimos: dependen del resultado. El segundo operador que reemplaza al primero (CU-01 A2) se resuelve en la interfaz antes de enviar. El 404 existente no usa este contrato.

## Reglas RN-01 a RN-10

- **RN-01.** La tasa de IVA es 19% fija. No es un campo de la petición ni una configuración.
- **RN-02.** Agregar IVA: `total = neto × 1,19`.
- **RN-03.** Quitar IVA: `neto = total ÷ 1,19`. Nunca `÷ 0,19` ni `× 0,81`.
- **RN-04.** En IVA y descuentos, las cifras se redondean al peso entero, con 0,5 hacia arriba, después de calcular con decimales.
  - IVA mostrado = total redondeado − neto redondeado.
  - Descuento mostrado = base redondeada − total redondeado.
  - Así `neto + IVA = total` y `base − descuento = total` siempre. `value` es la cifra redondeada.
  - "Hacia arriba" es hacia +∞ también en negativos, como `Math.round` en la maqueta: −59,5 pasa a −59.
  - El error binario de coma flotante no debe cambiar un 0,5 exacto.
- **RN-05.** `×` y `÷` se calculan antes que `+` y `−`; a igual precedencia, de izquierda a derecha.
- **RN-06.** El porcentaje depende de su posición:
  - `a + b%` y `a − b%`: `b%` es relativo a todo lo acumulado a la izquierda. `200 + 10%` da 220.
  - `b%` solo, o como factor de `×` o `÷`, vale `b/100`. `15% × 80.000` da 12.000.
- **RN-07.** Descuento: `total = base − base × p/100`. Es `dto` solo si la operación es exactamente `base − p %`.
- **RN-08.** Dividir por cero devuelve `DIVISION_BY_ZERO`: no hay resultado, no se registra y no se puede copiar.
- **RN-09.** Máximo 15 dígitos por número.
  - Cuentan enteros y decimales, incluido el cero inicial de `0,5`, igual que al teclear en la maqueta (línea 294). No cuentan el signo ni la coma.
  - Para poder encadenar y reutilizar resultados (CU-01 A6, CU-07), `value` se entrega con un máximo de 8 decimales y 15 dígitos en total. `100.000.000 ÷ 3` se entrega como 33333333,3333333.
  - Un resultado con más de 15 dígitos enteros ya no es exacto y devuelve `RESULT_OUT_OF_RANGE`.
- **RN-10.** El formato es responsabilidad de la interfaz: `$ `, miles con punto y hasta 2 decimales con coma. IVA y descuento se copian siempre como enteros. Se copia la misma cifra que se muestra.

## Discrepancias con la maqueta

| Tema | Maqueta | Decisión |
|---|---|---|
| Descuento sin redondear | `value` conserva decimales (líneas 346-351) y cada fila se redondea por separado (línea 400): `10 − 25%` muestra 10, 3 y 8 | Prevalece RN-04: 10, 2 y 8, con `value` 8 |
| Copiar del historial | Muestra `333.333,33` (línea 412), pero copia `$ 333.333` (líneas 413 y 440) | Prevalece RN-10: copia la cifra mostrada, `333.333,33` |
| `200 + 10% × 50` | Toma 10% de 200 antes de multiplicar: 1.200 (línea 264) | Prevalece RN-06: `b%` como primer factor vale `b/100`; da 205 |
| Resultado parcial | CU-01 paso 3 lo pide al ingresar el segundo número; la maqueta muestra el número que se teclea (líneas 382-384) | Se sigue la maqueta, referencia visual vinculante: la vista previa se muestra cuando no hay un número en edición |
| Vista previa con división por cero | Muestra `0` (línea 384) | El backend devuelve `DIVISION_BY_ZERO`; la interfaz muestra `0` hasta confirmar |

## Aceptación humana

Estos puntos quedan señalados para que los confirme una persona:

1. **Botón "Notas v1".** `DESIGN.md` y CU-13 lo limitan a la maqueta y piden no llevarlo a producción. Sin embargo, está en `maqueta.html` (línea 182), que es la referencia pixel perfect vinculante. Se conserva para cumplir el gate visual.
2. **Frases de ejemplo.** Los mismos documentos las limitan a la maqueta (línea 219). Se conservan porque KC.005 las exige.
3. **Texto de `RESULT_OUT_OF_RANGE`.** El prototipo no contempla este caso. Propuesta: "El resultado supera los 15 dígitos."
4. **Cálculo en el backend.** Contradice "Sin backend" y el texto literal de RN-11, como se explica en Arquitectura.
