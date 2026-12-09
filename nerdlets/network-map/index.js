import React from 'react';
import { NerdletStateContext, PlatformStateContext, nerdlet } from 'nr1';
import NetworkMap from '../../src/NetworkMap';

// Entrada do nerdlet: a conta escolhida fica na URL (dá para compartilhar o link do mapa).
export default class NetworkMapNerdlet extends React.Component {
  render() {
    return (
      <PlatformStateContext.Consumer>
        {platform => (
          <NerdletStateContext.Consumer>
            {state => {
              const accountId = (state && state.accountId) || (platform && platform.accountId) || null;
              return (
                <NetworkMap
                  accountId={accountId ? Number(accountId) : null}
                  onAccountChange={id => nerdlet.setUrlState({ accountId: id })}
                />
              );
            }}
          </NerdletStateContext.Consumer>
        )}
      </PlatformStateContext.Consumer>
    );
  }
}
