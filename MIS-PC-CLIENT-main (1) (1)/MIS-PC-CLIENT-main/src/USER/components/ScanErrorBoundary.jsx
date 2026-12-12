import { Component } from "react";
import { Button, Result } from "antd";

// Scan-station crashes used to unmount the whole React tree and leave a
// blank white screen. Keep the operator on a recoverable error panel.
export default class ScanErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    console.error("Scan screen crashed:", error, info);
  }

  handleReload = () => {
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <Result
          status="error"
          title="Scan screen could not continue"
          subTitle="The last scan caused a display error. Reload this station and scan again."
          extra={
            <Button type="primary" onClick={this.handleReload}>
              Reload station
            </Button>
          }
        />
      );
    }

    return this.props.children;
  }
}
