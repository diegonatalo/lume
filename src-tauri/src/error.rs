use serde::Serialize;

/// Error with a stable code the page can react to and a message for the person.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct AppError {
    pub code: &'static str,
    pub message: String,
}

pub type AppResult<T> = Result<T, AppError>;

impl AppError {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self { code, message: message.into() }
    }

    pub fn invalid_input() -> Self {
        Self::new("invalid-input", "Dados inválidos.")
    }

    /// An unexpected error: the detail (which may hold a path) stays out of the page.
    pub fn internal(detail: impl std::fmt::Display) -> Self {
        eprintln!("[lume] {detail}");
        Self::new("internal", "Algo deu errado.")
    }
}

impl From<std::io::Error> for AppError {
    fn from(error: std::io::Error) -> Self {
        Self::internal(error)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_the_detail_of_unexpected_errors_out_of_the_page() {
        let error = AppError::from(std::io::Error::other(r"secret path C:\Users"));
        assert_eq!(error, AppError::new("internal", "Algo deu errado."));
    }
}
