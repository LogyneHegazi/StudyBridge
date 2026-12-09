import { cloneElement, useId } from 'react';

export default function FormField({ label, help, error, children }) {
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
