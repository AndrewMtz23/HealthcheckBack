/**
 * Utilidad simple para logging
 */
const logger = {
    /**
     * Registra mensaje informativo
     * @param {string} message - Mensaje a registrar
     * @param {unknown} data - Datos adicionales (opcional)
     */
    info: (message: string, data?: unknown) => {
      console.log(`[INFO][${new Date().toISOString()}] ${message}`, data ? data : '');
    },

    /**
     * Registra mensaje de advertencia
     * @param {string} message - Mensaje a registrar
     * @param {unknown} data - Datos adicionales (opcional)
     */
    warn: (message: string, data?: unknown) => {
      console.warn(`[WARN][${new Date().toISOString()}] ${message}`, data ? data : '');
    },

    /**
     * Registra mensaje de error
     * @param {string} message - Mensaje a registrar
     * @param {unknown} error - Error a registrar (opcional)
     */
    error: (message: string, error?: unknown) => {
      console.error(`[ERROR][${new Date().toISOString()}] ${message}`, error ? error : '');
    }
  };

  export = logger;
