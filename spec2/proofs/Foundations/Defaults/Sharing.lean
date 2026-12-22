import Foundations.Defaults.Consumer
namespace LocalDefaults.Sharing
open Param Param.Free

-- Track polarity through nested arrows as well as data constructors.
def variance (pos : Bool) : Ty → Bool
  | .hole => pos
  | .opt a | .vec a => variance pos a
  | .pair a b => variance pos a && variance pos b
  | .arr a b => variance (!pos) a && variance pos b
  | _ => true

-- One side of a logical relation can be transported, leaving the
-- comparison run fixed. This handles double negation in function inputs.
def View {X Y Z : Type} (P : X → Z → Prop) (Q : Y → Z → Prop) :=
  ∃ f : X → Y, ∀ x z, P x z → Q (f x) z

variable {P : X → Z → Prop} {Q : Y → Z → Prop} {U : L → N → Prop} {V : M → N → Prop}
theorem selfView (P : X → Z → Prop) : View P P := ⟨id, fun _ _ h => h⟩

theorem optView (h : View P Q) : View (Observe.OptRel P) (Observe.OptRel Q) := by
  obtain ⟨f,hf⟩ := h
  refine ⟨Option.map f, ?_⟩
  intro x y e
  cases e with
  | none => exact .none
  | some p => exact .some (hf _ _ p)

theorem vecView (h : View P Q) : View (Bridge.Each P) (Bridge.Each Q) := by
  obtain ⟨f,hf⟩ := h
  refine ⟨List.map f, ?_⟩
  intro x y e
  induction e with
  | nil => exact .nil
  | cons p _ ih => exact .cons (hf _ _ p) ih

theorem pairView (h : View P Q) (k : View U V) :
    View (Observe.both P U) (Observe.both Q V) := by
  obtain ⟨f,hf⟩ := h
  obtain ⟨g,hg⟩ := k
  exact ⟨Prod.map f g, fun _ _ e => ⟨hf _ _ e.1, hg _ _ e.2⟩⟩

theorem mapSim {f : X → Y} (h : ∀ x z, P x z → Q (f x) z)
    {x : Run X} {z : Run Z} (s : Sim .exact P x z) : Sim .exact Q (mapR f x) z := by
  induction s with
  | ret r => exact .ret (h _ _ r)
  | fail => exact .fail
  | emit _ ih => exact .emit ih
  | more => exact .more
  | extend e => contradiction

def Arrow (P : X → Z → Prop) (U : L → N → Prop) (f : X → Run L) (g : Z → Run N) :=
  ∀ x z, P x z → Sim .exact U (f x) (g z)
theorem arrView (h : View Q P) (k : View U V) : View (Arrow P U) (Arrow Q V) := by
  obtain ⟨f,hf⟩ := h
  obtain ⟨g,hg⟩ := k
  exact ⟨fun a x => mapR g (a (f x)), fun _ _ e _ _ p => mapSim hg (e _ _ (hf _ _ p))⟩

theorem transport (t : Ty) (f : A → B) (R : B → C → Prop) :
    let P := Rel .exact (fun x z => R (f x) z) t
    let Q := Rel .exact R t
    (variance true t = true → View P Q) ∧ (variance false t = true → View Q P) := by
  induction t with
  | hole => exact ⟨fun _ => ⟨f,fun _ _ p => p⟩, fun e => by cases e⟩
  | opt a ih => exact ⟨fun h => optView (ih.1 h),fun h => optView (ih.2 h)⟩
  | vec a ih => exact ⟨fun h => vecView (ih.1 h),fun h => vecView (ih.2 h)⟩
  | pair a b l r =>
    simp only [variance,Bool.and_eq_true]
    exact ⟨fun h => pairView (l.1 h.1) (r.1 h.2),fun h => pairView (l.2 h.1) (r.2 h.2)⟩
  | arr a b l r =>
    simp only [variance,Bool.and_eq_true]
    exact ⟨fun h => arrView (l.2 h.1) (r.1 h.2),fun h => arrView (l.1 h.1) (r.2 h.2)⟩
  | _ => exact ⟨fun _ => selfView _,fun _ => selfView _⟩

def runAt (e : Tm [] t) (dev : Bool) (n : Nat) (A : Type) := eval dev n (nilEnv A) e

-- The map is independent of the producer, unfolding limit and build mode.
-- Empty is a semantic witness only. No hidden dictionary is supplied.
theorem oneView (t : Ty) (pos : variance true t = true) (A : Type) :
    ∃ view : Val Empty t → Val A t, ∀ (e : Tm [] t) dev n,
      Sim .exact (Rel .exact (@Eq A) t) (mapR view (runAt e dev n Empty)) (runAt e dev n A) := by
  obtain ⟨v,h⟩ := (transport t (Empty.elim : Empty → A) Eq).1 pos
  exact ⟨v, fun e dev n => mapSim h (closedTerm e dev (.inl rfl) _)⟩

theorem mapComp (x : Run X) (f : X → Y) (g : Y → Z) :
    mapR g (mapR f x) = mapR (fun a => g (f a)) x := by
  induction x with
  | emit _ _ ih => exact congrArg _ ih
  | _ => rfl

theorem mapEvents (x : Run X) (f : X → Y) : events (mapR f x) = events x := by
  induction x with
  | emit _ _ ih => exact congrArg _ ih
  | _ => rfl

-- The same evaluated result supplies both instantiations, with one trace.
theorem share (t : Ty) (pos : variance true t = true) (A B : Type) :
    ∃ views : Val Empty t → Val A t × Val B t, ∀ (e : Tm [] t) dev n,
      let r := runAt e dev n Empty
      let xy := mapR views r
      events xy = events r ∧
      Sim .exact (Rel .exact (@Eq A) t) (mapR Prod.fst xy) (runAt e dev n A) ∧
      Sim .exact (Rel .exact (@Eq B) t) (mapR Prod.snd xy) (runAt e dev n B) := by
  obtain ⟨f,h⟩ := oneView t pos A
  obtain ⟨g,k⟩ := oneView t pos B
  refine ⟨fun x => (f x,g x), ?_⟩
  intro e dev n
  simp only [mapComp,mapEvents]
  exact ⟨trivial,h e dev n,k e dev n⟩

-- A syntactic lambda is already a value. Its body only runs on application.
theorem deferred (body : Tm (a :: Γ) b) (ρ : Env A Γ) (dev : Bool) (n : Nat) :
    events (eval dev n ρ (.lam body)) = [] := rfl

#guard variance true (.arr (.arr .hole .bool) (.opt .hole))
#guard !variance true (.arr .hole .hole)
end LocalDefaults.Sharing
