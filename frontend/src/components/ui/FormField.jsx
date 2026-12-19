import { cloneElement, useId } from 'react';

// Connect the supplied input to its label, optional instructions and validation feedback.
export default function FormField({ label, help, error, children }) {
    // Give each label a stable input ID and connect help and error text for screen readers.
    const generatedId = useId();
    const id = children.props.id ?? generatedId;
    const describedBy = [
        children.props['aria-describedby'],
        help && `${id}-help`,
        error && `${id}-error`,
    ].filter(Boolean).join(' ') || undefined;

    return (
        <div className="ui-field">
            <label htmlFor={id}>{label}</label>
            {/* Copy the supplied React element with these accessibility attributes while keeping its existing props. */}
            {cloneElement(children, {
                id,
                'aria-describedby': describedBy,
                'aria-invalid': error ? true : children.props['aria-invalid'],
            })}
            {help && <small id={`${id}-help`}>{help}</small>}
            {error && <small id={`${id}-error`} className="ui-field-error">{error}</small>}
        </div>
    );
}
