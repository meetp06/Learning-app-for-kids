import React from 'react';
import { View, Text } from 'react-native';

export class ErrorBoundary extends React.Component {
  state = { hasError: false, error: null };
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  render() {
    if (this.state.hasError) {
      return (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20 }}>
          <Text style={{ color: 'red', fontSize: 18 }}>Error: {this.state.error?.message}</Text>
          <Text>{this.state.error?.stack}</Text>
        </View>
      );
    }
    return this.props.children;
  }
}
