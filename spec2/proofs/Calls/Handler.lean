/- An attached `catch` protects the subject and nothing after it.
   So an immediate construct-and-match has two continuations. -/
namespace CallStudy
namespace Handler

inductive Out (E A : Type) where
  | ok (a : A) | fault (e : E) | loop

variable {E P U B : Type}

/-- `match subject with data catch recover` -/
def matchCatch (subject : Out E U) (data : U → Out E B) (recover : E → Out E B) : Out E B :=
  match subject with
  | .ok u => data u
  | .fault e => recover e
  | .loop => .loop

def bind (m : Out E P) (f : P → Out E B) : Out E B := matchCatch m f .fault

/-- Building the tagged value is `ok` after the arguments. -/
def build (inj : P → U) (args : Out E P) : Out E U := bind args (fun p => .ok (inj p))

/-- The tag can go, if both continuations are kept apart. -/
theorem keep_both (inj : P → U) (args : Out E P) (data : U → Out E B) (recover : E → Out E B) :
    matchCatch (build inj args) data recover =
      matchCatch args (fun p => data (inj p)) recover := by
  cases args <;> rfl

/-- Protecting the whole direct call, `try handler(args) catch recover`. -/
def wholeCall (args : Out E P) (handler : P → Out E B) (recover : E → Out E B) : Out E B :=
  matchCatch (bind args handler) .ok recover

/-- It agrees for all arguments exactly when `recover` would rethrow every
    fault the handler can raise. -/
theorem whole_call_iff (handler : P → Out E B) (recover : E → Out E B) :
    (∀ args, wholeCall args handler recover = matchCatch args handler recover) ↔
      ∀ p e, handler p = .fault e → recover e = .fault e := by
  constructor
  · intro h p e hp
    have := h (.ok p)
    simpa [wholeCall, bind, matchCatch, hp] using this
  · intro h args
    cases args with
    | fault e => rfl
    | loop => rfl
    | ok p =>
      cases hp : handler p with
      | ok b => simp [wholeCall, bind, matchCatch, hp]
      | loop => simp [wholeCall, bind, matchCatch, hp]
      | fault e => simp [wholeCall, bind, matchCatch, hp, h p e hp]

end Handler
end CallStudy
