# Contrato de Licença de Uso (Loja Única)

## 1. Licença concedida

É concedida ao comprador uma licença **não exclusiva, intransferível e limitada a uma única loja / único CNPJ**, para instalar e usar o sistema **Gestão financeira** em infraestrutura própria (VPS ou servidor local), para fins internos de gestão de vendas, crediário, estoque e caixa.

## 2. Restrições

É proibido:

- revender, sublicenciar, distribuir ou disponibilizar o código a terceiros;
- hospedar o sistema como serviço (SaaS) ou atender mais de uma loja/empresa com a mesma instalação;
- remover avisos de propriedade ou engenharia reversa para contornar limitações de licença;
- usar o sistema para atividade ilegal.

Para atender múltiplas lojas ou operar como serviço, é necessária licença comercial separada.

## 3. Responsabilidades do licenciado

O comprador é responsável por:

- contratar e manter hospedagem, domínio, certificado HTTPS e **backups testados**;
- gerenciar segredos (`JWT_SECRET`, senha do banco e do administrador) e controlar acesso físico e de rede ao servidor;
- cumprir a LGPD e demais leis aplicáveis quanto ao tratamento de CPF, telefone, endereço e dados financeiros dos clientes, inclusive política de privacidade, acesso e exclusão quando solicitado;
- manter senhas fortes e desativar usuários que não devem mais acessar o sistema.

## 4. Garantia e limitação de responsabilidade

O sistema é fornecido **"como está"**, sem garantia de adequação a fins específicos e sem garantia de que não contenha defeitos. O licenciador não se responsabiliza por perda de dados, lucros cessantes, indisponibilidade, falhas de backup, erros de concorrência ou consequências do uso em produção sem os cuidados desta licença. O suporte, quando contratado, é definido em acordo separado.

## 5. Vigência

A licença vigora enquanto o comprador cumprir estes termos. O uso fora das condições aqui previstas encerra a autorização de uso imediatamente.

---
Antes de usar em produção, leia `README-INSTALACAO.md` e execute o backup de validação.
