import { Component } from 'react';

// impede que uma exceção de renderização desmonte a aplicação inteira e deixe só a cor do fundo
export default class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) { return { error }; }

  componentDidCatch(error) { console.error('Erro na interface:', error?.message); }

  render() {
    if (this.state.error) {
      return (
        <main className="login">
          <h1>Gestão financeira</h1>
          <section className="card">
            <p role="alert">A tela encontrou um problema e foi interrompida. Seus dados continuam salvos.</p>
            <p className="note">{this.state.error?.message}</p>
            <button type="button" onClick={() => window.location.reload()}>Recarregar página</button>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}
