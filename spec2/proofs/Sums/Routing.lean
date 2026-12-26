namespace Position
variable {A B C D X E F W : Type}

-- Stable routing on already classified data. Each input contributes
-- exactly one value to its destination.
def split : List (Sum A B) → List A × List B
  | [] => ([],[])
  | .inl a :: xs => let (as, bs) := split xs; (a :: as, bs)
  | .inr b :: xs => let (as, bs) := split xs; (as, b :: bs)

-- An observation of one execution includes its order of interactions.
-- For divergence we keep only a finite observed prefix. A step can
-- depend on the current world as well as on the item.
inductive Exit (E F A : Type) where
  | returned (a : A)
  | raised (e : E)
  | faulted (f : F)
  | diverged

def post (g : A → B) : Exit E F A → Exit E F B
  | .returned a => .returned (g a)
  | .raised e => .raised e
  | .faulted f => .faulted f
  | .diverged => .diverged

abbrev Step (W E F X Y : Type) := W → X → W × Exit E F Y
abbrev Batch (W E F Y : Type) := W × Exit E F (List Y)
def walk (f : Step W E F X A) : W → List X → Batch W E F A
  | w, [] => (w, .returned [])
  | w, x :: xs =>
    match f w x with
    | (v,.returned a) =>
        let (u,r) := walk f v xs
        (u,post (a :: ·) r)
    | (v,.raised e) => (v,.raised e)
    | (v,.faulted e) => (v,.faulted e)
    | (v,.diverged) => (v,.diverged)

def routed (f : Step W E F X (Sum A B)) : W → List X → W × Exit E F (List A × List B)
  | w, [] => (w, .returned ([],[]))
  | w, x :: xs =>
    match f w x with
    | (v,.returned (.inl a)) =>
        let (u,r) := routed f v xs
        (u,post (fun t => (a :: t.1,t.2)) r)
    | (v,.returned (.inr b)) =>
        let (u,r) := routed f v xs
        (u,post (fun t => (t.1,b :: t.2)) r)
    | (v,.raised e) => (v,.raised e)
    | (v,.faulted e) => (v,.faulted e)
    | (v,.diverged) => (v,.diverged)

def afterwards (g : A → B) (run : W × Exit E F A) := (run.1, post g run.2)

theorem once (f : Step W E F X (Sum A B)) (w : W) (xs : List X) :
    routed f w xs = afterwards split (walk f w xs) := by
  induction xs generalizing w with
  | nil => rfl
  | cons x xs ih =>
    generalize h : f w x = step
    obtain ⟨v,r⟩ := step
    rcases r with (a|b) | e | e | _ <;> simp [walk,routed,h,ih,afterwards,post]
    all_goals cases (walk f v xs).2 <;> rfl

end Position
