# Decisiones de cálculo de k-Calc

Reglas que cumplen los contratos de `calculation.ts` y que deben cumplir el motor, la API y la interfaz.

Fuentes, todas en `prototipo/`:

- **CU-nn, RN-nn**: `design/casos-de-uso.md.docx`
- **DESIGN**: `design/DESIGN.md.docx`
- **Lev. §n**: `Kalculadora.pdf`
- **maqueta:n**: línea n de `design/maqueta.html`
- **EDT**: actividad KC.001 aprobada
- **Técnica**: decisión de esta actividad, sin fuente en los documentos

## Reglas

| Regla | Aplicación | Fuente |
|---|---|---|
| RN-01 | El IVA es 19% fijo. La petición no lleva tasa. | RN-01 · Lev. §6.2 |
| RN-02 | `agregar_iva`: total = neto × 1,19; IVA = total − neto. | RN-02 · Lev. §4 |
| RN-03 | `quitar_iva`: neto = total ÷ 1,19. Nunca ÷ 0,19 ni × 0,81. | RN-03 · Lev. §2, §5 |
| RN-04 | En IVA y descuento, cada extremo se calcula con decimales y se redondea al peso, 0,5 hacia arriba. El IVA o descuento mostrado es la diferencia entre los valores redondeados. | RN-04 · EDT |
| RN-05 | × y ÷ se calculan antes que + y −. | RN-05 |
| RN-06 | `a + b%` y `a − b%` usan todo lo acumulado a la izquierda. `a × b%` = a·b/100. Un `b%` solo, o como primer factor, vale b/100. | RN-06 · CU-05 |
| RN-07 | total = base − base·p/100. El tipo es `dto` solo si la operación es exactamente `base − p %`. | RN-07 · CU-04 |
| RN-08 | Dividir por cero responde `division_por_cero`. No hay resultado ni registro, y la copia queda deshabilitada. | RN-08 · CU-01 A4 |
| RN-09 | Un número `ingresado` tiene máximo 15 dígitos, contando decimales y el cero inicial de `0,5`. | RN-09 · maqueta:294 |
| RN-10 | Copia en formato chileno con máximo 2 decimales. El número plano va sin `$` ni miles, con coma decimal. | RN-10 · Lev. §6.5 |

## Contrato

- **Números.** Viajan como texto decimal canónico: `1190000`, `0.5`, `-5`. Se rechazan `1e3`, `01`, `1.0`, `1,5`, `+1`, `.5` y `-0`. El motor no debe convertirlos a `number`. (EDT)
- **Precisión de una operación básica.** El resultado se redondea a 8 decimales, como la maqueta, con 0,5 hacia arriba. (maqueta:242)
- **Negativos.** "0,5 hacia arriba" significa hacia +∞, como `Math.round` en la maqueta: −2,5 pasa a −2. RN-04 no lo precisa. (maqueta:244, 362)
- **Origen `resultado`.** Marca una cifra encadenada o reutilizada. Admite signo y hasta 60 dígitos, contando decimales. Como referencia, el producto de dos enteros de 15 dígitos ocupa 30. (EDT; el valor 60 es decisión Técnica)
- **Alcance del límite de 60.** Vale para toda cifra de la respuesta, incluido el desglose. Si una lo supera, el motor responde `limite_excedido` con `digitos_resultado`. (Técnica)
- **Edición de un resultado.** Al presionar "Usar" y borrar dígitos, la cifra conserva el origen `resultado`. Agregar dígitos sigue RN-09: si ya tiene 15 o más, se rechaza. (Técnica; maqueta:294, 376)
- **Largo de la operación.** Máximo 200 tokens. (Técnica)
- **Un solo número.** `evaluar` lo acepta y vale ese número. En la interfaz, `=` con un solo número no hace nada ni registra. (maqueta:343)
- **Resultado parcial.** Usa `evaluar` sin el operador final y no se registra en el historial. (maqueta:384 · RN-12)
- **Descuento con operación en curso.** La interfaz evalúa primero y envía `[resultado, −, p, %]`. (CU-04 A3)
- **Expresión.** No incluye el " =" final; lo agrega la interfaz. Los números de una operación básica o descuento llevan hasta 8 decimales. En IVA es la base redondeada: `$ 1.000.000 + IVA 19%`. (maqueta:276, 363, 369)
- **IVA de monto cero.** `monto_cero` aplica cuando la base exacta es 0, no cuando se redondea a 0. (CU-02 A2 · maqueta:359)

## Textos de error

| Error | Texto | Fuente |
|---|---|---|
| `division_por_cero` | No se puede dividir por cero. | CU-01 A4 |
| `monto_cero` | Ingresa un monto distinto de cero. | CU-02 A2 |
| `limite_excedido` · `digitos_ingresados` | Máximo 15 dígitos por número. | CU-01 A5 |
| `operacion_incompleta` · `sin_numero` | Primero ingresa un número. | CU-01 A1 |
| `operacion_incompleta` · `falta_numero` | Falta un número después de ×. | CU-01 A3 |
| `operacion_incompleta` · `sin_monto` | Ingresa un monto antes de usar IVA. | CU-02 A1 |
| `falla_comunicacion` | No se pudo calcular. Revisa tu conexión e inténtalo de nuevo. | Técnica |
| `peticion_invalida` | No se pudo leer la operación. Presiona C para empezar de nuevo. | Técnica |
| `limite_excedido` · `digitos_resultado` | El resultado es demasiado grande. Usa números más pequeños. | Técnica |
| `limite_excedido` · `tokens` | La operación es demasiado larga. Divídela en partes. | Técnica |

Los textos técnicos siguen el tono de DESIGN: tuteo, frases cortas y qué hacer.

La división por cero muestra además, en la línea de mensaje, "Revisa la operación o presiona C para empezar de nuevo." (CU-01 A4). Los avisos que dependen solo del teclado, como "Después de % elige una operación.", son de la interfaz y no viajan a la API.

## Discrepancias

| Tema | Maqueta | Documentos | Resolución |
|---|---|---|---|
| Decimales en descuento | Conserva decimales en el resultado (maqueta:346-351) | RN-04: al peso | Prevalece RN-04. |
| % como primer factor | `100 + 10% × 50` da 600 (maqueta:264) | RN-06: b/100 | Prevalece RN-06: da 105. |
| `$` en el visor | Muestra la cifra sin `$` (maqueta:393) | CU-02 a CU-05 escriben `$ 1.190.000` | Sin `$`, por fidelidad visual (EDT). |
| Copia de un básico no entero | Sin `$` (maqueta:394, 424) | RN-10 pone `$`; CU-09 muestra `333.333,33` | Sin `$` (EDT). |
| Decimales del número plano | Hasta 8 (maqueta:245) | RN-10: máximo 2 | Máximo 2: `333333,33`. |
| Copia de un no entero desde el historial | Copia `$ 333.333` aunque la fila muestra `333.333,33` (maqueta:412-413, 440) | CU-06 A3: copia su resultado | Copia lo que muestra la fila. |
| Aviso "Usando $ X" con un no entero | Redondea al peso (maqueta:376) | CU-07 solo da un ejemplo entero | Muestra `333.333,33`, sin `$`. La cifra reutilizada conserva sus decimales. |
| Parcial al escribir el segundo número | Muestra ese número; el parcial aparece tras el operador o % (maqueta:382-384) | CU-01 paso 3: resultado parcial abajo | Como la maqueta, por fidelidad visual. |
| División por cero al usar IVA | Solo avisa; la copia sigue activa (maqueta:358) | RN-08: deshabilita la copia | Prevalece RN-08: mismo estado de error que con `=`. |
| Backend | Calcula en el navegador | "Sin backend" (requisitos no funcionales) y "Nada se envía a un servidor" (RN-11) | La EDT pide una API. Es sin estado: recibe comando y tokens, y no los guarda. No recibe el historial ni la frase dictada. |

## Elementos propios de la maqueta

CU-13 y DESIGN (anti-patrones) dicen que el botón "Notas v1" y las frases de ejemplo no van a producción. La EDT exige fidelidad de píxeles con la maqueta, que los muestra. Resolución de la EDT:

| Elemento | Resolución |
|---|---|
| Frases de ejemplo (maqueta:219) | Se conservan y funcionan, porque KC.005 las exige. |
| Botón "Notas v1" (maqueta:182) | Se conserva visualmente. No abre el diálogo. |
| Pie "Maqueta v1 para validar…" (maqueta:220) | Se conserva visualmente. |
| Diálogo de notas (CU-13) | No se implementa. |
| Nota por cálculo, horas × tarifa y copiar todo el historial (maqueta:596-600) | No se implementan: son propuestas sin aprobar. |

## Persistencia

El historial vive solo en `sessionStorage`, clave `kcalc.historial.v1`, con máximo 50 entradas (RN-11 · Lev. §7). No hay persistencia en servidor, migraciones ni uso de PostgreSQL, aunque el entorno lo ofrezca.
