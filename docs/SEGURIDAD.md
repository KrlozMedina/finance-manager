# Seguridad

Finance Manager gestiona información financiera. Las prácticas descritas para el proyecto incluyen autenticación, autorización por espacio de trabajo y validación de operaciones en el backend.

## Controles documentados

- La autenticación es necesaria para acceder a recursos protegidos.
- La pertenencia al espacio de trabajo se valida en el backend.
- Los permisos por rol se aplican en las operaciones de API.
- Los recursos financieros están asociados a espacios de trabajo.
- Las credenciales se mantienen fuera del control de versiones.
- El acceso a la base de datos se realiza desde el backend.
- Las operaciones de movimientos incluyen validación y controles de idempotencia.

## Manejo de secretos

- No publiques archivos `.env.local`.
- No incluyas claves OAuth, cadenas de conexión, tokens ni secretos en commits.
- Utiliza variables de entorno para la configuración sensible.
- Si una credencial se expone, revócala y genera una nueva.

## Reporte de vulnerabilidades

No publiques detalles sensibles de una vulnerabilidad en una incidencia pública. Contacta de forma privada al responsable del repositorio e incluye una descripción y los pasos necesarios para reproducir el problema.

> Esta documentación describe las medidas indicadas por el proyecto; no constituye una auditoría de seguridad ni una garantía de ausencia de vulnerabilidades.
